import { initializeApp, getApps } from 'firebase/app';
import { 
  initializeFirestore, 
  persistentLocalCache,
  connectFirestoreEmulator,
  doc, 
  setDoc, 
  getDoc, 
  getDocs, 
  getDocsFromServer,
  deleteDoc, 
  collection, 
  onSnapshot, 
  getDocFromServer,
  getDocFromCache,
  getDocsFromCache,
  query,
  where,
  orderBy,
  limit,
  writeBatch,
  serverTimestamp,
  runTransaction,
  deleteField,
  FieldPath,
  type SetOptions
} from 'firebase/firestore';
import {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  GoogleAuthProvider,
  signOut as fbSignOut,
  onAuthStateChanged,
  updateProfile,
  User,
} from 'firebase/auth';
import { getDeviceId, getDeviceName } from '../utils/deviceIdentity';
import { cleanupTransientLocalStorage, estimateLocalStorageBytes } from '../utils/storage';
import { isSuperAdminEmail } from '../config/superAdmin';
import { REALTIME_COLLECTIONS } from '../config/realtimeCollections';
import { restoreWarehouseJsonAtomic } from './warehouseJsonRestore';
import { compareWorkVolumeManualOrder } from '../utils/catalogDisplayOrder';
import { formatDateTime } from '../utils/dateFormatter';
import { CURRENT_DATA_SCHEMA_VERSION, getPendingDataSchemaMigrations, readDataSchemaVersion } from '../config/dataSchema';
import { clearRememberedVerifiedAuthIdentity } from '../utils/offlineAccess';
import { assertP21DemoFullProjectSaveBoundary, assertP21DemoWriterBoundary } from '../utils/p21DemoWriterBoundary';
import { normalizeStructureGroupConfig, type ProjectStructureConfig } from '../utils/structureGroupUtils';
import { planQuickGroupRename, type QuickGroupRenameRequest } from '../utils/quickGridStructureEdits';
import type { RoomProgressItem, FloorPlan, CrewRecord, TeamInfo, WorkVolume } from '../types';
import { validateEmptyRoomCategoryDetach, type EmptyRoomCategoryDetachRequest } from '../utils/emptyRoomCategoryDetach';
import { validateRoomMainCategoryChange, type RoomMainCategoryChangeRequest } from '../utils/roomMainCategoryChange';
import { crewAutoTeamId, normalizeTeamDirectoryName } from '../utils/teamDirectoryIntegrity';
import { commitCrewAutoTeamPair } from './crewAutoTeamCloud';
import { appendAtomicPushReceipts,isAtomicPushOutboxEnabled,isOfflineCreatePushOutboxEnabled,runWithOptionalPush } from './pushReceiptWriter';
import { lookupPushIntent,projectAfterMerge,type PushIntentScope } from './pushIntentRegistry';
import type { DirectHighlightCommitRequest } from '../utils/floorHighlightDirectShapes';
import { canApplyDirectHighlightShapes, canApplyDirectHighlightQuantity, withDirectHighlightShapes, withDirectHighlightQuantity, verifyDirectHighlightMeasurement, isDirectPrimaryCategory } from '../utils/floorHighlightDirectShapes';
import { floorMetricSourceKey } from '../utils/highlightMetricGeometry';
import { roomCategoryMergePaths } from '../utils/roomFormulaRetention';
import { planRoomQuantityAdjustment, assertQuantityAdjustmentApproved, geometryChanged, type QuantityAdjustmentRequest } from '../utils/roomQuantityAdjustment';
const env = (import.meta as any).env || {};
const p21DemoWriterGates = {
  roomSidecarDemo: String(env.VITE_P21_ROOM_SIDECAR_DEMO || '') === 'P21_LOCAL_EMULATOR_ONLY',
  trustedWarehouseDemo: String(env.VITE_P21_TRUSTED_WAREHOUSE_DEMO || '') === 'P21_LOCAL_EMULATOR_ONLY',
} as const;
export const APP_ENVIRONMENT: 'DEV' | 'PROD' = String(env.VITE_APP_ENV || (env.DEV || env.MODE === 'development' ? 'DEV' : 'PROD')).toUpperCase() === 'PROD' ? 'PROD' : 'DEV';
const isDev = APP_ENVIRONMENT === 'DEV';
const PROD_FIREBASE_PROJECT_ID = 'com-example-qlct-61329';
const emulatorRequested = String(env.VITE_USE_FIREBASE_EMULATORS || 'false').toLowerCase() === 'true';

if (emulatorRequested && APP_ENVIRONMENT === 'PROD') {
  throw new Error('REFUSING: Firebase Emulator mode may only run with VITE_APP_ENV=DEV.');
}

function normalizeEmulatorHost(value: unknown): string {
  const raw = String(value || 'auto').trim();
  if (!raw || raw.toLowerCase() === 'auto') {
    if (typeof window !== 'undefined' && window.location?.hostname) return window.location.hostname;
    return '127.0.0.1';
  }
  return raw.replace(/^https?:\/\//i, '').replace(/\/$/, '').split(':')[0] || '127.0.0.1';
}

function normalizeEmulatorPort(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : fallback;
}

export const FIREBASE_EMULATOR_ENABLED = emulatorRequested && isDev;
export const FIREBASE_EMULATOR_HOST = normalizeEmulatorHost(env.VITE_FIREBASE_EMULATOR_HOST);
export const FIREBASE_AUTH_EMULATOR_PORT = normalizeEmulatorPort(env.VITE_FIREBASE_AUTH_EMULATOR_PORT, 9099);
export const FIRESTORE_EMULATOR_PORT = normalizeEmulatorPort(env.VITE_FIRESTORE_EMULATOR_PORT, 8080);
export const FIREBASE_STORAGE_EMULATOR_PORT = normalizeEmulatorPort(env.VITE_FIREBASE_STORAGE_EMULATOR_PORT, 9199);
export const FIREBASE_EMULATOR_PROJECT_ID = String(env.VITE_FIREBASE_EMULATOR_PROJECT_ID || 'demo-hnl-qltc-dev').trim();

if (FIREBASE_EMULATOR_ENABLED) {
  if (FIREBASE_EMULATOR_PROJECT_ID === PROD_FIREBASE_PROJECT_ID) {
    throw new Error('REFUSING: Firebase Emulator projectId must never equal the production projectId.');
  }
  if (!FIREBASE_EMULATOR_PROJECT_ID.startsWith('demo-')) {
    throw new Error('REFUSING: Local Emulator projectId must use the demo-* prefix so SDK fallbacks cannot reach live Firebase resources.');
  }
}

const hostedFirebaseConfig = {
  apiKey: 'AIzaSyAShhTKSnmLMOEm4dST--1_X7fjJUE4znY',
  authDomain: 'com-example-qlct-61329.firebaseapp.com',
  projectId: 'com-example-qlct-61329',
  storageBucket: 'com-example-qlct-61329.firebasestorage.app',
  messagingSenderId: '119152410850',
  appId: '1:119152410850:web:c2aee2135428af34ef5ebb',
  firestoreDatabaseId: '(default)'
};

const emulatorFirebaseConfig = {
  apiKey: 'demo-hnl-qltc-key',
  authDomain: `${FIREBASE_EMULATOR_PROJECT_ID}.firebaseapp.com`,
  projectId: FIREBASE_EMULATOR_PROJECT_ID,
  storageBucket: `${FIREBASE_EMULATOR_PROJECT_ID}.firebasestorage.app`,
  messagingSenderId: '000000000000',
  appId: '1:000000000000:web:hnlqltcemulatordev',
  firestoreDatabaseId: '(default)'
};

// PROD preserves the existing Firebase project as its compatibility fallback.
// DEV MUST be explicit and may never silently point at production data. Missing DEV
// configuration fails closed instead of using com-example-qlct-61329.
const blankFirebaseConfig = { apiKey: '', authDomain: '', projectId: '', storageBucket: '', messagingSenderId: '', appId: '', firestoreDatabaseId: '(default)' };
const defaultFirebaseConfig = FIREBASE_EMULATOR_ENABLED
  ? emulatorFirebaseConfig
  : APP_ENVIRONMENT === 'PROD'
    ? hostedFirebaseConfig
    : blankFirebaseConfig;

const sanitizeConfigValue = (val: string | undefined, fallback: string): string => {
  if (!val) return fallback;
  const trimmed = val.trim();
  if (
    trimmed === '' || 
    trimmed.startsWith('YOUR_') || 
    trimmed.includes('<YOUR_') || 
    trimmed.includes('YOUR_FIREBASE') ||
    trimmed.includes('YOUR_GOOGLE')
  ) {
    return fallback;
  }
  return trimmed;
};

const firebaseConfig = FIREBASE_EMULATOR_ENABLED
  ? emulatorFirebaseConfig
  : {
      apiKey: sanitizeConfigValue(env.VITE_FIREBASE_API_KEY, defaultFirebaseConfig.apiKey),
      authDomain: sanitizeConfigValue(env.VITE_FIREBASE_AUTH_DOMAIN, defaultFirebaseConfig.authDomain),
      projectId: sanitizeConfigValue(env.VITE_FIREBASE_PROJECT_ID, defaultFirebaseConfig.projectId),
      storageBucket: sanitizeConfigValue(env.VITE_FIREBASE_STORAGE_BUCKET, defaultFirebaseConfig.storageBucket),
      messagingSenderId: sanitizeConfigValue(env.VITE_FIREBASE_MESSAGING_SENDER_ID, defaultFirebaseConfig.messagingSenderId),
      appId: sanitizeConfigValue(env.VITE_FIREBASE_APP_ID, defaultFirebaseConfig.appId),
      firestoreDatabaseId: env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || env.VITE_FIRESTORE_DATABASE_ID || defaultFirebaseConfig.firestoreDatabaseId
    };

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
  !firebaseConfig.apiKey.includes('YOUR_') &&
  !firebaseConfig.apiKey.includes('mock') &&
  firebaseConfig.projectId &&
  !firebaseConfig.projectId.includes('mock')
);

if (!isFirebaseConfigured) {
  console.error(`⚠️ THIẾU CẤU HÌNH FIREBASE ${APP_ENVIRONMENT}. DEV không bao giờ fallback sang Firebase PROD; hãy khai báo đúng VITE_FIREBASE_* trước khi test.`);
}

if (!isDev && !firebaseConfig.appId) {
  console.warn('⚠️ Firebase Web App ID (VITE_FIREBASE_APP_ID) đang trống. Auth/Firestore hiện có thể vẫn chạy, nhưng nên cấu hình App ID thật của đúng Web App trong Firebase Console.');
}

export const firebaseApp = !getApps().length ? initializeApp(firebaseConfig) : getApps()[0];
const app = firebaseApp;
const dbId = firebaseConfig.firestoreDatabaseId;

// V6.2.9: Firestore multi-tab persistence uses localStorage coordination keys such as
// `firestore_mutations_*`. When the origin localStorage is close to its browser quota,
// Firestore 12.x can throw an INTERNAL ASSERTION FAILED / QuotaExceededError before the
// app has a chance to recover. Multi-device sync does NOT require multi-tab persistence.
// Use the default single-tab persistent IndexedDB cache instead, which keeps offline data
// but avoids the WebStorage mutation-coordination path that caused the crash in the video.
try {
  const localBytes = estimateLocalStorageBytes();
  if (localBytes > 3 * 1024 * 1024) {
    const cleaned = cleanupTransientLocalStorage();
    if (cleaned.removed > 0) {
      console.warn('[Storage pressure] Cleared transient cache before Firestore init:', cleaned);
    }
  }
} catch (_) {}

// V6.3.0 Firebase-only migration: Firestore's official persistent IndexedDB cache
// becomes the runtime offline database. The custom localforage business arrays remain
// read-only migration compatibility until Golden verification proves they can be
// removed. Using persistentLocalCache() avoids creating a second authoritative DB.
try {
  const cleaned = cleanupTransientLocalStorage();
  const remaining = estimateLocalStorageBytes();
  if (cleaned.removed > 0 || remaining > 2 * 1024 * 1024) {
    console.info('[Firestore storage preflight]', { ...cleaned, remainingBytesApprox: remaining });
  }
} catch (_) {}

let dbInstance: any;
try {
  dbInstance = initializeFirestore(app, {
    localCache: persistentLocalCache(),
    experimentalAutoDetectLongPolling: true,
  }, dbId);
} catch (e) {
  // A browser that cannot open IndexedDB must still start. This fallback is deliberately
  // memory-only and is surfaced in diagnostics; it must not silently re-enable the
  // custom business database as a second source of truth.
  console.warn('Firestore persistent cache initialization warning; falling back to memory cache:', e);
  dbInstance = initializeFirestore(app, {
    experimentalAutoDetectLongPolling: true,
  }, dbId);
}

export const db = dbInstance;

if (FIREBASE_EMULATOR_ENABLED) {
  connectFirestoreEmulator(db, FIREBASE_EMULATOR_HOST, FIRESTORE_EMULATOR_PORT);
  console.info('[Firebase DEV Emulator] Firestore connected', {
    host: FIREBASE_EMULATOR_HOST,
    port: FIRESTORE_EMULATOR_PORT,
    projectId: FIREBASE_EMULATOR_PROJECT_ID,
  });
}

export const auth = getAuth(app);

if (FIREBASE_EMULATOR_ENABLED) {
  const authHostForUrl = FIREBASE_EMULATOR_HOST.includes(':')
    ? `[${FIREBASE_EMULATOR_HOST}]`
    : FIREBASE_EMULATOR_HOST;
  connectAuthEmulator(auth, `http://${authHostForUrl}:${FIREBASE_AUTH_EMULATOR_PORT}`, { disableWarnings: true });
  console.info('[Firebase DEV Emulator] Auth connected', {
    host: FIREBASE_EMULATOR_HOST,
    port: FIREBASE_AUTH_EMULATOR_PORT,
  });
}

const authListeners: Array<(user: User | null) => void> = [];

function normalizeEmail(email?: string | null): string {
  return (email || '').trim().toLowerCase();
}

function getCurrentAppUser(): User | null {
  return auth.currentUser;
}


function getMemberDocIdsForUser(user: { uid?: string | null; email?: string | null }): string[] {
  // Canonical email MUST be checked first. A UID document is legacy compatibility only
  // and may never override an existing email role (including an inactive/revoked email row).
  const ids = new Set<string>();
  const email = normalizeEmail(user.email);
  if (email) ids.add(email);
  if (user.uid) ids.add(user.uid);
  return Array.from(ids);
}

export interface CloudProjectSummary {
  id: string;
  name: string;
  role?: string;
  createdAt?: number;
  updatedAt?: number;
  createdAtSource?: 'cloud' | 'migrating';
  /**
   * Archived projects remain fully intact in Firestore/R2 but are excluded from
   * normal active-project navigation until an ADMIN restores them.
   */
  archivedAt?: number;
  archivedByUid?: string;
  archivedByEmail?: string;
  /**
   * When this project has been safely merged into another Cloud project, this
   * points to the canonical projectId. The source project is kept as an archive.
   */
  canonicalProjectId?: string;
  /**
   * Project IDs that were merged into this canonical project and are hidden from
   * the normal project/chat list for the current account.
   */
  aliases?: string[];
}

function projectAccessDocId(projectId: string, email: string): string {
  return `${projectId}__${encodeURIComponent(normalizeEmail(email))}`;
}

/**
 * Local project IDs are discovery *candidates only*. They NEVER grant access.
 * This is important for legacy projects such as the original `default` project:
 * old builds may still have a valid projects/{id}/members/{email} document while
 * users/{uid}.projects / projectAccess were never created. We probe the candidate
 * against Firestore Rules; permission-denied means it is silently discarded.
 */
function readLocalProjectDiscoveryCandidates(): Record<string, { id: string; name?: string; updatedAt?: number }> {
  const result: Record<string, { id: string; name?: string; updatedAt?: number }> = {};
  if (typeof window === 'undefined') return result;
  try {
    const raw = localStorage.getItem('construction_projects_list');
    if (raw) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        list.forEach((item: any) => {
          const id = String(item?.id || '').trim();
          if (!id) return;
          result[id] = { id, name: String(item?.name || id), updatedAt: Number(item?.updatedAt || 0) };
        });
      }
    }
  } catch (_) {}
  const activeId = String(sessionStorage.getItem('active_project_id') || localStorage.getItem('active_project_id') || '').trim();
  if (activeId && !result[activeId]) {
    const legacyNameKey = activeId === 'default' ? 'construction_project_name' : `construction_project_name_${activeId}`;
    result[activeId] = { id: activeId, name: localStorage.getItem(legacyNameKey) || activeId, updatedAt: 0 };
  }
  // `default` is the historical project ID used by the first releases (for example
  // Mizuki). It may be missing from every modern discovery index even on a fresh
  // device. Probing this single well-known ID is safe because Firestore Rules still
  // decide whether the signed-in account may read it.
  if (!result.default) {
    result.default = { id: 'default', name: localStorage.getItem('construction_project_name') || 'default', updatedAt: 0 };
  }
  return result;
}

async function writeProjectAccessIndex(
  projectId: string,
  email: string,
  role: string,
  projectName = '',
  active = true
): Promise<void> {
  const normalizedEmail = normalizeEmail(email);
  if (!projectId || !normalizedEmail) return;
  await setDoc(doc(db, 'projectAccess', projectAccessDocId(projectId, normalizedEmail)), {
    projectId,
    email: normalizedEmail,
    role: String(role || 'VIEWER').toUpperCase(),
    projectName: projectName || projectId,
    active,
    updatedAt: serverTimestamp(),
  }, { merge: true });
}

// Compatibility discovery row supported by the already-deployed V6.2.1 Rules.
// Keep this invitation until the invited account has written users/{uid}.projects.
// projectAccess is a newer optimization only; failure to write it must NEVER prevent
// VIEWER/EDITOR discovery on projects that were assigned while older Rules are live.
async function ensureProjectInvitationIndex(
  projectId: string,
  email: string,
  role: string,
  projectName = ''
): Promise<void> {
  const normalizedEmail = normalizeEmail(email);
  if (!projectId || !normalizedEmail) return;
  const currentUser = getCurrentRealFirebaseUser();
  const invId = `${projectId}_${normalizedEmail}`;
  await setDoc(doc(db, 'projectInvitations', invId), {
    projectId,
    projectName: projectName || projectId,
    email: normalizedEmail,
    invitedEmail: normalizedEmail,
    role: String(role || 'VIEWER').toUpperCase(),
    createdByUid: currentUser?.uid || null,
    updatedAt: serverTimestamp(),
  }, { merge: true });
}

export async function repairProjectAccessIndexForProject(projectId: string, force = false): Promise<void> {
  if (!projectId || projectAccessRepairInFlight.has(projectId)) return;
  if (!force && projectAccessRepairCompleted.has(projectId)) return;
  projectAccessRepairInFlight.add(projectId);
  try {
    const user = getCurrentRealFirebaseUser();
    if (!user) return;
    const roleInfo = await fetchProjectUserRoleFromCloud(projectId, user);
    if (!roleInfo.allowed || roleInfo.role !== 'ADMIN') return;

    const projectSnap = await getDoc(doc(db, 'projects', projectId));
    const projectName = projectSnap.exists() ? String(projectSnap.data()?.name || projectId) : projectId;
    const members: Array<{ email: string; role: string }> = (await fetchProjectMembersFromCloud(projectId))
      .filter((member) => member?.email && member?.active !== false)
      .map((member) => ({
        email: normalizeEmail(member.email),
        role: String(member?.role || 'VIEWER').toUpperCase(),
      }));

    // Do not run the compatibility invitation and the newer projectAccess write in one
    // Promise.all. On projects still using older production Rules, projectAccess is
    // expected to fail. We want a deterministic guarantee that every active member gets
    // the backward-compatible invitation first.
    let invitationFailures = 0;
    for (const member of members) {
      try {
        await ensureProjectInvitationIndex(projectId, member.email, member.role, projectName);
      } catch (err) {
        invitationFailures++;
        console.warn(`Project invitation repair warning (${member.email}):`, err);
        continue;
      }
      await writeProjectAccessIndex(projectId, member.email, member.role, projectName, true).catch((err) => {
        // projectAccess is an optional newer index while older production Rules may
        // reject it. Invitation compatibility above is the required discovery path.
        console.warn(`projectAccess optional repair warning (${member.email}):`, err);
      });
    }
    // Only mark the project repaired for this page-session when every required
    // compatibility invitation succeeded. A temporary network/rules failure must be
    // allowed to retry on a later owner snapshot instead of being suppressed forever.
    if (invitationFailures === 0) projectAccessRepairCompleted.add(projectId);
  } finally {
    projectAccessRepairInFlight.delete(projectId);
  }
}

function cloudTimestampToMillis(value: any): number {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value?.toMillis === 'function') {
    const millis = value.toMillis();
    return Number.isFinite(millis) ? millis : 0;
  }
  if (typeof value?.seconds === 'number') {
    return Math.round(value.seconds * 1000 + Number(value.nanoseconds || 0) / 1_000_000);
  }
  return 0;
}

const projectMigrationInFlight = new Set<string>();
const projectAccessRepairInFlight = new Set<string>();
const projectAccessRepairCompleted = new Set<string>();
const userProjectIndexSignatureCache = new Map<string, string>();
const discoveryProjectCache = new Map<string, { at: number; summary: CloudProjectSummary | null }>();
// Coalesce the burst of discovery-source snapshots that arrives during Auth/startup.
// Entries are invalidated immediately when an authoritative discovery source changes.
const DISCOVERY_VERIFICATION_CACHE_MS = 5_000;
const projectRootMetadataTouchAt = new Map<string, number>();

const WORK_VOLUME_FINANCIAL_COLLECTION = 'work_volume_financials';

function normalizeUnitPrice(value: unknown): number {
  const amount = Number(value || 0);
  return Number.isFinite(amount) && amount >= 0 ? amount : 0;
}

function normalizeFinancialInputExpression(value: unknown): string | null {
  const expression = String(value ?? '').trim();
  if (!expression) return null;
  const sanitized = expression.replace(/^=/, '').replace(/[xX×]/g, '*').replace(/[:÷]/g, '/');
  return /^[0-9+\-*/().,\s]+$/.test(sanitized) ? expression : null;
}

function financialRecordFromWorkVolume(item: any): Record<string, any> | null {
  if (!item?.id || item.unitPrice === undefined || item.unitPrice === null) return null;
  return {
    id: String(item.id),
    unitPrice: normalizeUnitPrice(item.unitPrice),
    unitPriceExpression: normalizeFinancialInputExpression(item.inputExpressions?.unitPrice),
    deleted: item.deleted === true,
    updatedAt: Number(item.updatedAt || Date.now()),
  };
}

async function migrateWorkVolumeFinancialsV6(projectId: string): Promise<void> {
  const rootSnap = await getDocFromServer(doc(db, 'projects', projectId));
  if (!rootSnap.exists()) return;
  if (readDataSchemaVersion(rootSnap.data()?.dataSchemaVersion) >= 6) return;

  const roleInfo = await fetchProjectUserRoleFromCloud(projectId, getCurrentRealFirebaseUser());
  if (roleInfo.verification !== 'verified' || !roleInfo.allowed || roleInfo.role !== 'ADMIN') {
    throw new Error('WORK_VOLUME_FINANCIAL_MIGRATION_ADMIN_REQUIRED');
  }

  const rows = await getDocsFromServer(collection(db, 'projects', projectId, 'work_volumes'));
  let batch = writeBatch(db);
  let operations = 0;
  const flush = async () => {
    if (!operations) return;
    await batch.commit();
    batch = writeBatch(db);
    operations = 0;
  };

  for (const row of rows.docs) {
    const data = row.data();
    if (data?.unitPrice === undefined || data?.unitPrice === null) continue;
    const financialRef = doc(db, 'projects', projectId, WORK_VOLUME_FINANCIAL_COLLECTION, row.id);
    batch.set(financialRef, {
      id: row.id,
      unitPrice: normalizeUnitPrice(data.unitPrice),
      deleted: data.deleted === true,
      migratedFromWorkVolumes: true,
      updatedAt: Number(data.updatedAt || Date.now()),
      updatedByUid: getCurrentRealFirebaseUser()?.uid || '',
      updatedByEmail: normalizeEmail(getCurrentRealFirebaseUser()?.email),
    }, { merge: true });
    batch.update(row.ref, { unitPrice: deleteField() });
    operations += 2;
    if (operations >= 350) await flush();
  }
  await flush();
}

async function readWorkVolumeFinancials(projectId: string, serverOnly = false, failOnUnavailable = false): Promise<Map<string, any>> {
  const result = new Map<string, any>();
  try {
    const snap = serverOnly
      ? await getDocsFromServer(collection(db, 'projects', projectId, WORK_VOLUME_FINANCIAL_COLLECTION))
      : await getDocs(collection(db, 'projects', projectId, WORK_VOLUME_FINANCIAL_COLLECTION));
    snap.forEach((row) => {
      const data = row.data();
      if (data?.deleted === true) return;
      result.set(row.id, data);
    });
  } catch (err) {
    if (failOnUnavailable) throw err;
    // Callers without financial access never rely on this collection. Returning an
    // empty map is safe only when the caller explicitly does not require ADMIN prices.
    console.debug('[Financial isolation] financial collection unavailable for current role', err);
  }
  return result;
}

/**
 * Centralized, idempotent project-root migration runner.
 *
 * - Never changes projectId, name, ownerUid or ownerEmail.
 * - Adds legacy createdAt only once using Firestore server time.
 * - Advances dataSchemaVersion only forward to CURRENT_DATA_SCHEMA_VERSION.
 * - EDITOR/VIEWER may be denied by Rules; a later ADMIN/SUPER ADMIN open retries it.
 *
 * Business screens must not add new ad-hoc legacy project-root migrations. Add future
 * versions to dataSchema.ts and implement their non-destructive root migration here.
 */
export async function ensureProjectMigrationsInCloud(projectId: string): Promise<void> {
  if (!projectId || projectMigrationInFlight.has(projectId)) return;
  const user = getCurrentRealFirebaseUser();
  if (!user || !user.email) return;

  projectMigrationInFlight.add(projectId);
  try {
    const preflight = await getDocFromServer(doc(db, 'projects', projectId));
    if (preflight.exists() && readDataSchemaVersion(preflight.data()?.dataSchemaVersion) < 6) {
      await migrateWorkVolumeFinancialsV6(projectId);
    }
    const ref = doc(db, 'projects', projectId);
    await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists()) return;
      const data = snap.data();
      const currentDataSchema = readDataSchemaVersion(data?.dataSchemaVersion);
      const pending = getPendingDataSchemaMigrations(currentDataSchema);
      const needsCreatedAt = !data?.createdAt;
      if (!needsCreatedAt && pending.length === 0) return;

      const patch: Record<string, any> = {};
      if (needsCreatedAt) {
        patch.createdAt = serverTimestamp();
        patch.createdAtMigrated = true;
        patch.createdAtMigrationVersion = 1;
        patch.createdAtMigrationAt = serverTimestamp();
      }
      if (pending.length > 0) {
        patch.dataSchemaVersion = CURRENT_DATA_SCHEMA_VERSION;
        patch.dataSchemaMigratedFrom = currentDataSchema;
        patch.dataSchemaMigrationAt = serverTimestamp();
        patch.dataSchemaMigrationNames = pending.map((step) => step.name);
      }
      transaction.update(ref, patch);
    });
  } catch (err) {
    // Permission errors are expected for non-admin roles. The migration stays pending
    // and is retried later; no local value is promoted as authoritative Cloud metadata.
    console.warn(`[Project migration] ${projectId}:`, err);
  } finally {
    projectMigrationInFlight.delete(projectId);
  }
}

/** Backward-compatible alias retained for older callers/tests. */
export async function ensureProjectCreatedAtInCloud(projectId: string): Promise<void> {
  return ensureProjectMigrationsInCloud(projectId);
}

function getUserProjectIndexSignature(projectId: string, projectName: string, role: string): string {
  return `${projectId}|${String(projectName || projectId).trim()}|${String(role || 'VIEWER').toUpperCase()}`;
}

function primeUserProjectIndexCache(uid: string, projects: Record<string, any>): void {
  if (!uid || !projects || typeof projects !== 'object') return;
  Object.entries(projects).forEach(([projectId, item]: [string, any]) => {
    if (!projectId || !item) return;
    userProjectIndexSignatureCache.set(
      `${uid}:${projectId}`,
      getUserProjectIndexSignature(projectId, String(item?.name || projectId), String(item?.role || 'VIEWER'))
    );
  });
}

async function registerProjectForCurrentUser(projectId: string, projectName: string, role = 'ADMIN'): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !user.uid || (user as any).isAnonymous || !projectId) return;

  const normalizedEmail = normalizeEmail(user.email);
  const normalizedRole = String(role || 'VIEWER').toUpperCase();
  const normalizedName = String(projectName || projectId).trim() || projectId;
  const cacheKey = `${user.uid}:${projectId}`;
  const signature = getUserProjectIndexSignature(projectId, normalizedName, normalizedRole);

  // Idempotent guard: discovery listeners can fire several times for the same project.
  // Do not rewrite users/{uid} merely to change Date.now(), otherwise that write itself
  // retriggers the users/{uid} listener and creates a read/write feedback loop.
  if (userProjectIndexSignatureCache.get(cacheKey) === signature) {
    console.debug('[user index write]', projectId, 'skipped');
    return;
  }

  const now = Date.now();
  await setDoc(doc(db, 'users', user.uid), {
    uid: user.uid,
    email: normalizedEmail,
    projects: {
      [projectId]: {
        id: projectId,
        name: normalizedName,
        role: normalizedRole,
        updatedAt: now,
      }
    },
    updatedAt: now,
  }, { merge: true });
  userProjectIndexSignatureCache.set(cacheKey, signature);
  console.debug('[user index write]', projectId, 'written');
}

export type UserCatalogTemplateKind = 'workVolumes' | 'teams' | 'materialNorms' | 'materials' | 'equipment';

export interface UserCatalogTemplate {
  id: string;
  name: string;
  kind: UserCatalogTemplateKind;
  items: any[];
  createdAt: number;
  updatedAt: number;
}

const sanitizeCatalogTemplateItems = (items: any[]): any[] => {
  const safe = Array.isArray(items) ? items.slice(0, 40) : [];
  return safe.map((item) => JSON.parse(JSON.stringify(item, (_key, value) => value === undefined ? null : value)));
};

export async function fetchUserCatalogTemplates(): Promise<UserCatalogTemplate[]> {
  await ensureAuth();
  const user = getCurrentRealFirebaseUser();
  if (!user?.uid) return [];
  const snap = await getDocFromServer(doc(db, 'users', user.uid));
  if (!snap.exists()) return [];
  const raw = snap.data()?.catalogTemplates;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item: any) => item && typeof item.id === 'string' && typeof item.name === 'string' && ['workVolumes', 'teams', 'materialNorms', 'materials', 'equipment'].includes(item.kind))
    .map((item: any) => ({
      id: String(item.id),
      name: String(item.name).slice(0, 80),
      kind: item.kind,
      items: Array.isArray(item.items) ? item.items.slice(0, 40) : [],
      createdAt: Number(item.createdAt || 0),
      updatedAt: Number(item.updatedAt || 0),
    }))
    .sort((a: UserCatalogTemplate, b: UserCatalogTemplate) => b.updatedAt - a.updatedAt)
    .slice(0, 12);
}

export async function saveUserCatalogTemplate(input: Omit<UserCatalogTemplate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<UserCatalogTemplate> {
  await ensureAuth();
  const user = getCurrentRealFirebaseUser();
  if (!user?.uid) throw new Error('Bạn cần đăng nhập Google để lưu mẫu dùng chung giữa thiết bị.');
  const current = await fetchUserCatalogTemplates().catch(() => []);
  const now = Date.now();
  const id = String(input.id || `catalog-template-${now}-${Math.random().toString(36).slice(2, 8)}`);
  const existing = current.find((item) => item.id === id);
  const next: UserCatalogTemplate = {
    id,
    name: String(input.name || '').trim().slice(0, 80) || 'Mẫu chưa đặt tên',
    kind: input.kind,
    items: sanitizeCatalogTemplateItems(input.items),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  const merged = [next, ...current.filter((item) => item.id !== id)].slice(0, 12);
  await setDoc(doc(db, 'users', user.uid), { catalogTemplates: merged }, { merge: true });
  return next;
}

export async function deleteUserCatalogTemplate(templateId: string): Promise<void> {
  await ensureAuth();
  const user = getCurrentRealFirebaseUser();
  if (!user?.uid) throw new Error('Bạn cần đăng nhập Google.');
  const current = await fetchUserCatalogTemplates().catch(() => []);
  await setDoc(doc(db, 'users', user.uid), {
    catalogTemplates: current.filter((item) => item.id !== templateId),
  }, { merge: true });
}

export async function deleteUserCatalogTemplates(templateIds: string[]): Promise<void> {
  await ensureAuth();
  const user = getCurrentRealFirebaseUser();
  if (!user?.uid) throw new Error('Bạn cần đăng nhập Google.');
  const ids = new Set((templateIds || []).map((id) => String(id || '').trim()).filter(Boolean));
  if (ids.size === 0) return;
  const current = await fetchUserCatalogTemplates().catch(() => []);
  await setDoc(doc(db, 'users', user.uid), {
    catalogTemplates: current.filter((item) => !ids.has(item.id)),
  }, { merge: true });
}

export async function fetchCurrentUserProjectsFromCloud(): Promise<CloudProjectSummary[]> {
  try {
    await ensureAuth();
    const user = getCurrentRealFirebaseUser();
    if (!user || !user.uid || !user.email) return [];

    if (isSuperAdminEmail(user.email)) {
      const snap = await getDocsFromServer(collection(db, 'projects'));
      return snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as any))
        .filter((item: any) => item && item.id && item.deleted !== true)
        .map((item: any) => ({
          id: String(item.id),
          name: String(item.name || item.id),
          role: 'ADMIN',
          createdAt: cloudTimestampToMillis(item.createdAt),
          createdAtSource: cloudTimestampToMillis(item.createdAt) ? 'cloud' as const : 'migrating' as const,
          updatedAt: cloudTimestampToMillis(item.updatedAt),
          canonicalProjectId: String(item.canonicalProjectId || item.mergedIntoProjectId || '').trim() || undefined,
        }))
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }

    // users/{uid}.projects is discovery-only. Every candidate must be revalidated
    // against the canonical project root + member document from the server before it
    // becomes visible. Stale role/index data must never grant discovery access.
    const snap = await getDocFromServer(doc(db, 'users', user.uid));
    if (!snap.exists()) return [];
    const projects = snap.data()?.projects;
    if (!projects || typeof projects !== 'object') return [];

    const result: CloudProjectSummary[] = [];
    for (const item of Object.values(projects) as any[]) {
      const projectId = String(item?.id || '').trim();
      if (!projectId) continue;
      try {
        const projectSnap = await getDocFromServer(doc(db, 'projects', projectId));
        if (!projectSnap.exists() || projectSnap.data()?.deleted === true) continue;
        const projectData = projectSnap.data();
        const normalizedUserEmail = normalizeEmail(user.email);
        const ownerVerified = String(projectData?.ownerUid || '') === user.uid
          || (Boolean(normalizedUserEmail) && normalizeEmail(projectData?.ownerEmail) === normalizedUserEmail);
        let role: 'ADMIN' | 'EDITOR' | 'VIEWER' = 'ADMIN';
        if (!ownerVerified) {
          const roleInfo = await fetchProjectUserRoleFromCloud(projectId, user);
          if (roleInfo.verification !== 'verified' || !roleInfo.allowed) continue;
          role = roleInfo.role;
        }
        const createdAt = cloudTimestampToMillis(projectData?.createdAt);
        result.push({
          id: projectId,
          name: String(projectData?.name || item?.name || projectId),
          role,
          createdAt,
          createdAtSource: createdAt ? 'cloud' : 'migrating',
          updatedAt: cloudTimestampToMillis(projectData?.updatedAt) || Number(item?.updatedAt || 0),
          archivedAt: cloudTimestampToMillis(projectData?.archivedAt),
          archivedByUid: String(projectData?.archivedByUid || '') || undefined,
          archivedByEmail: normalizeEmail(projectData?.archivedByEmail) || undefined,
          canonicalProjectId: String(projectData?.canonicalProjectId || projectData?.mergedIntoProjectId || '').trim() || undefined,
        });
      } catch (err) {
        // Cloud verification unavailable/denied => fail closed. The candidate can be
        // rediscovered after reconnect; never surface its cached/index role as authority.
        console.warn('[Project discovery] canonical verification failed:', projectId, err);
      }
    }
    return result.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch (err) {
    console.warn('fetchCurrentUserProjectsFromCloud warning:', err);
    return [];
  }
}


/**
 * Proactively materialize the signed-in user's project index from pending invitations.
 *
 * Why this exists:
 * - Invitation listeners are realtime, but a modal can be opened before Firebase Auth has
 *   finished restoring the Google session.
 * - Older builds may have a valid projectInvitations row while users/{uid}.projects is empty.
 * - Production can temporarily run older Firestore Rules, so projectInvitations remains the
 *   compatibility discovery path.
 *
 * This function never grants access from the invitation alone: it verifies the actual
 * project/member permission first, then writes only the signed-in user's own users/{uid}
 * index (which existing Rules allow).
 */
export async function refreshCurrentUserProjectDiscovery(): Promise<number> {
  const user = getCurrentRealFirebaseUser();
  if (!user?.uid || !user.email) return 0;
  const email = normalizeEmail(user.email);
  // SUPER ADMIN discovers projects directly from the projects collection; invitation
  // materialization is unnecessary and would create a redundant per-user index for every project.
  if (isSuperAdminEmail(email)) return 0;
  const invitationQueries = [
    query(collection(db, 'projectInvitations'), where('invitedEmail', '==', email)),
    query(collection(db, 'projectInvitations'), where('email', '==', email)),
  ];
  const handled = new Set<string>();
  let repaired = 0;

  for (const invQuery of invitationQueries) {
    const invSnap = await getDocs(invQuery).catch((err) => {
      console.warn('Project discovery refresh invitation query warning:', err);
      return null;
    });
    if (!invSnap) continue;

    for (const invDoc of invSnap.docs) {
      if (handled.has(invDoc.id)) continue;
      handled.add(invDoc.id);
      const data = invDoc.data();
      const inviteEmail = normalizeEmail(data?.invitedEmail || data?.email);
      const projectId = String(data?.projectId || '').trim();
      if (!projectId || inviteEmail !== email) continue;

      const roleInfo = await fetchProjectUserRoleFromCloud(projectId, user).catch(() => ({
        allowed: false,
        role: 'VIEWER' as const,
        isCloudSynced: false,
      }));
      if (!roleInfo.allowed) continue;

      let projectName = String(data?.projectName || data?.name || projectId);
      try {
        const projectSnap = await getDocFromServer(doc(db, 'projects', projectId));
        if (projectSnap.exists() && !projectSnap.data()?.deleted) {
          projectName = String(projectSnap.data()?.name || projectName);
        }
      } catch (_) {
        // Permission was already proven above. Cached/offline name from the invitation is fine.
      }

      await registerProjectForCurrentUser(projectId, projectName, roleInfo.role).catch((err) => {
        console.warn('Project discovery refresh user-index warning:', err);
      });
      repaired += 1;
    }
  }
  return repaired;
}

export function subscribeCurrentUserProjectsRealtime(onUpdate: (projects: CloudProjectSummary[]) => void): () => void {
  const user = getCurrentRealFirebaseUser();
  if (!user || !user.uid || !user.email) { onUpdate([]); return () => {}; }
  const email = normalizeEmail(user.email);
  let userProjects: Record<string, any> = {};
  let invitationProjects: Record<string, any> = {};
  let legacyInvitationProjects: Record<string, any> = {};
  let accessProjects: Record<string, any> = {};
  let ownerUidProjects: Record<string, any> = {};
  let ownerEmailProjects: Record<string, any> = {};
  let localCandidateProjects: Record<string, any> = readLocalProjectDiscoveryCandidates();
  let cancelled = false;
  let refreshSeq = 0;
  let emitTimer: ReturnType<typeof setTimeout> | null = null;
  const pendingSources = new Set<string>();
  const cacheKeyFor = (projectId: string) => `${user.uid}:${projectId}`;
  const invalidateProject = (projectId: string) => discoveryProjectCache.delete(cacheKeyFor(projectId));

  const collapseCanonicalProjects = (result: CloudProjectSummary[]): CloudProjectSummary[] => {
    const byId = new Map(result.map((project) => [project.id, project]));
    const aliasesByTarget = new Map<string, string[]>();
    const resolveCanonical = (project: CloudProjectSummary): string | null => {
      let targetId = project.canonicalProjectId;
      const seen = new Set<string>([project.id]);
      while (targetId && !seen.has(targetId)) {
        const target = byId.get(targetId);
        if (!target) return null;
        seen.add(targetId);
        if (!target.canonicalProjectId || target.canonicalProjectId === target.id) return target.id;
        targetId = target.canonicalProjectId;
      }
      return targetId && byId.has(targetId) ? targetId : null;
    };
    result.forEach((project) => {
      const targetId = resolveCanonical(project);
      if (!targetId || targetId === project.id) return;
      aliasesByTarget.set(targetId, [...(aliasesByTarget.get(targetId) || []), project.id]);
    });
    return result
      .filter((project) => {
        const targetId = resolveCanonical(project);
        return !targetId || targetId === project.id;
      })
      .map((project) => ({ ...project, aliases: aliasesByTarget.get(project.id) || project.aliases }))
      .sort((a,b) => Number(b.updatedAt||0)-Number(a.updatedAt||0));
  };

  if (isSuperAdminEmail(email)) {
    // SUPER ADMIN gets one realtime collection listener instead of N owner/member/index
    // listeners plus N follow-up project reads. This keeps global project discovery fast
    // even when the company has many projects.
    const allProjectsQuery = collection(db, 'projects');
    const unsubscribe = onSnapshot(allProjectsQuery, (snap) => {
      const result: CloudProjectSummary[] = snap.docs
        .map((d) => {
          const data = d.data();
          const createdAt = cloudTimestampToMillis(data?.createdAt);
          const canonicalRaw = String(data?.canonicalProjectId || data?.mergedIntoProjectId || '').trim();
          return {
            id: d.id,
            name: String(data?.name || d.id),
            role: 'ADMIN',
            createdAt,
            createdAtSource: createdAt ? 'cloud' as const : 'migrating' as const,
            updatedAt: cloudTimestampToMillis(data?.updatedAt),
            archivedAt: cloudTimestampToMillis(data?.archivedAt),
            archivedByUid: String(data?.archivedByUid || '') || undefined,
            archivedByEmail: normalizeEmail(data?.archivedByEmail) || undefined,
            canonicalProjectId: canonicalRaw && canonicalRaw !== d.id ? canonicalRaw : undefined,
            __deleted: data?.deleted === true,
          } as CloudProjectSummary & { __deleted?: boolean };
        })
        .filter((project) => !(project as any).__deleted)
        .map(({ __deleted, ...project }: any) => project);
      onUpdate(collapseCanonicalProjects(result));
    }, (err) => {
      console.warn('SUPER ADMIN all-projects realtime error:', err);
      // If production Rules have not been deployed yet, fail closed instead of showing
      // projects from stale local cache as if global access were active.
      onUpdate([]);
    });
    return unsubscribe;
  }

  const emit = async (source: string) => {
    const startedAt = Date.now();
    const seq = ++refreshSeq;
    // Local project metadata is only a discovery candidate, never authorization.
    // Re-read it for every emission so a project created while this subscription is
    // already mounted is verified immediately instead of waiting for a remount.
    localCandidateProjects = readLocalProjectDiscoveryCandidates();
    const ids = new Set<string>([
      ...Object.keys(userProjects),
      ...Object.keys(invitationProjects),
      ...Object.keys(legacyInvitationProjects),
      ...Object.keys(accessProjects),
      ...Object.keys(ownerUidProjects),
      ...Object.keys(ownerEmailProjects),
      ...Object.keys(localCandidateProjects),
    ]);
    const result: CloudProjectSummary[] = [];
    let verificationUnavailable = false;

    for (const id of ids) {
      if (cancelled || seq !== refreshSeq) return;
      const durableHint = userProjects[id] || accessProjects[id] || invitationProjects[id] || legacyInvitationProjects[id] || ownerUidProjects[id] || ownerEmailProjects[id];
      const localHint = localCandidateProjects[id];
      const hint = durableHint || localHint || {};
      const cacheKey = cacheKeyFor(id);
      const cachedVerification = discoveryProjectCache.get(cacheKey);
      if (cachedVerification && Date.now() - cachedVerification.at <= DISCOVERY_VERIFICATION_CACHE_MS) {
        if (cachedVerification.summary) result.push(cachedVerification.summary);
        continue;
      }

      try {
        const projectRef = doc(db, 'projects', id);
        // Project discovery is authorization-sensitive. Always ask the server; a cached
        // root/index role can be stale after revocation or account switching.
        const snap = await getDocFromServer(projectRef);
        if (cancelled || seq !== refreshSeq) return;
        if (!snap.exists() || snap.data()?.deleted) {
          discoveryProjectCache.set(cacheKey, { at: Date.now(), summary: null });
          continue;
        }
        const data = snap.data();
        const createdAt = cloudTimestampToMillis(data?.createdAt);
        const updatedAt = cloudTimestampToMillis(data?.updatedAt) || Number(hint.updatedAt || 0);
        const ownerVerified = String(data?.ownerUid || '') === user.uid
          || (Boolean(email) && normalizeEmail(data?.ownerEmail) === email);

        let effectiveRole: 'ADMIN' | 'EDITOR' | 'VIEWER';
        if (ownerVerified) {
          effectiveRole = 'ADMIN';
        } else {
          // users/{uid}.projects, projectAccess and invitation roles are candidates only.
          // Canonical projects/{id}/members/{email|uid} is authoritative.
          const roleInfo = await fetchProjectUserRoleFromCloud(id, user);
          if (cancelled || seq !== refreshSeq) return;
          if (roleInfo.verification !== 'verified' || !roleInfo.allowed) {
            discoveryProjectCache.delete(cacheKey);
            continue;
          }
          effectiveRole = roleInfo.role;
        }

        // Repair indexes only after canonical Cloud verification succeeds.
        registerProjectForCurrentUser(id, String(data?.name || hint.name || id), effectiveRole).catch(() => {});
        if (!createdAt && effectiveRole === 'ADMIN') ensureProjectMigrationsInCloud(id).catch(() => {});
        const canonicalProjectIdRaw = String(data?.canonicalProjectId || data?.mergedIntoProjectId || '').trim();
        const canonicalProjectId = canonicalProjectIdRaw && canonicalProjectIdRaw !== id ? canonicalProjectIdRaw : undefined;
        const summary: CloudProjectSummary = {
          id,
          name: String(data?.name || hint.name || id),
          role: effectiveRole,
          createdAt,
          createdAtSource: createdAt ? 'cloud' : 'migrating',
          updatedAt,
          archivedAt: cloudTimestampToMillis(data?.archivedAt),
          archivedByUid: String(data?.archivedByUid || '') || undefined,
          archivedByEmail: normalizeEmail(data?.archivedByEmail) || undefined,
          canonicalProjectId,
        };
        discoveryProjectCache.set(cacheKey, { at: Date.now(), summary });
        result.push(summary);
      } catch (err: any) {
        if (cancelled || seq !== refreshSeq) return;
        // A denied/stale local candidate is an individual rejection, not a reason to
        // hide every other project that was verified successfully in the same pass.
        // Transport/backend failures still defer the whole emission so an incomplete
        // list is never presented as authoritative.
        discoveryProjectCache.delete(cacheKey);
        const code = String(err?.code || err?.name || '').toLowerCase();
        const candidateRejected = code.includes('permission-denied') || code.includes('not-found');
        if (!candidateRejected) verificationUnavailable = true;
        console.warn('[Project discovery] server verification failed closed:', id, err);
        continue;
      }
    }

    if (!cancelled && seq === refreshSeq) {
      // A network/backend failure is not an authoritative empty/partial project list.
      // Do not overwrite the caller's previously known local recovery list; the next
      // realtime/reconnect event will retry canonical verification. Access to any
      // retained local project still goes through the independent role/offline-lease guard.
      if (verificationUnavailable) {
        console.debug('[discovery emit] deferred because canonical verification is unavailable', source);
        return;
      }
      const collapsed = collapseCanonicalProjects(result);
      console.debug('[discovery emit]', source, 'ids=', ids.size, 'result=', collapsed.length, 'duration=', Date.now() - startedAt);
      onUpdate(collapsed);
    }
  };

  const scheduleEmit = (source: string) => {
    if (cancelled) return;
    pendingSources.add(source);
    // Invalidate any in-flight emit immediately. It will stop at the next await/loop
    // boundary instead of continuing to probe every project after a newer snapshot.
    refreshSeq++;
    if (emitTimer) clearTimeout(emitTimer);
    emitTimer = setTimeout(() => {
      emitTimer = null;
      const sources = Array.from(pendingSources).join(',');
      pendingSources.clear();
      void emit(sources || source);
    }, 160);
  };

  // All six discovery listeners produce an initial snapshot. Wait until every source
  // has answered before canonical verification so startup does not verify the same
  // project set six times. Errors still mark a source ready and keep discovery fail-closed.
  const initialDiscoverySources = new Set([
    'user-index',
    'invitation',
    'legacy-invitation',
    'project-access',
    'owner-uid',
    'owner-email',
  ]);
  const scheduleDiscoveryEmit = (source: string) => {
    const wasInitial = initialDiscoverySources.delete(source);
    if (initialDiscoverySources.size > 0) return;
    scheduleEmit(wasInitial ? 'initial-sources-ready' : source);
  };
  const markDiscoverySourceError = (source: string, label: string, err: any) => {
    console.warn(label, err);
    scheduleDiscoveryEmit(source);
  };

  const applyQueryChanges = (
    snap: any,
    target: Record<string, any>,
    kind: 'invitation' | 'access' | 'owner',
    ownerRole = 'ADMIN'
  ) => {
    for (const change of snap.docChanges()) {
      const d = change.doc;
      const x = d.data();
      const projectId = kind === 'owner' ? d.id : String(x?.projectId || '');
      if (!projectId) continue;
      invalidateProject(projectId);
      if (change.type === 'removed' || x?.deleted || x?.active === false) {
        delete target[projectId];
        continue;
      }
      const name = String(x?.projectName || x?.name || projectId);
      const role = kind === 'owner' ? ownerRole : String(x?.role || 'VIEWER').toUpperCase();
      target[projectId] = {
        id: projectId,
        name,
        role,
        updatedAt: cloudTimestampToMillis(x?.updatedAt || x?.createdAt),
      };
      if (kind === 'access') registerProjectForCurrentUser(projectId, name, role).catch(() => {});
      if (kind === 'owner') {
        registerProjectForCurrentUser(projectId, name, 'ADMIN').catch(() => {});
        // completed-set makes this effectively once/session after success. If a required
        // invitation repair failed earlier (network/rules), a later owner doc change may
        // retry instead of leaving the project unrepaired for the whole session.
        repairProjectAccessIndexForProject(projectId).catch(() => {});
      }
    }
  };

  const unsubs: Array<() => void> = [];
  unsubs.push(onSnapshot(doc(db, 'users', user.uid), (snap) => {
    const data = snap.exists() ? snap.data() : {};
    const nextProjects = data?.projects && typeof data.projects === 'object' ? data.projects : {};
    const allIds = new Set([...Object.keys(userProjects), ...Object.keys(nextProjects)]);
    for (const id of allIds) {
      const a = userProjects[id];
      const b = nextProjects[id];
      if (JSON.stringify([a?.name, a?.role]) !== JSON.stringify([b?.name, b?.role])) invalidateProject(id);
    }
    userProjects = nextProjects;
    primeUserProjectIndexCache(user.uid, userProjects);
    scheduleDiscoveryEmit('user-index');
  }, (err) => markDiscoverySourceError('user-index', 'User project index realtime error:', err)));

  const invitationQ = query(collection(db, 'projectInvitations'), where('invitedEmail', '==', email));
  unsubs.push(onSnapshot(invitationQ, (snap) => {
    applyQueryChanges(snap, invitationProjects, 'invitation');
    scheduleDiscoveryEmit('invitation');
  }, (err) => markDiscoverySourceError('invitation', 'Project invitations realtime error:', err)));

  const legacyInvitationQ = query(collection(db, 'projectInvitations'), where('email', '==', email));
  unsubs.push(onSnapshot(legacyInvitationQ, (snap) => {
    applyQueryChanges(snap, legacyInvitationProjects, 'invitation');
    scheduleDiscoveryEmit('legacy-invitation');
  }, (err) => markDiscoverySourceError('legacy-invitation', 'Legacy project invitations realtime error:', err)));

  const accessQ = query(collection(db, 'projectAccess'), where('email', '==', email));
  unsubs.push(onSnapshot(accessQ, (snap) => {
    applyQueryChanges(snap, accessProjects, 'access');
    scheduleDiscoveryEmit('project-access');
  }, (err) => markDiscoverySourceError('project-access', 'Project access index realtime error:', err)));

  const ownerUidQ = query(collection(db, 'projects'), where('ownerUid', '==', user.uid));
  unsubs.push(onSnapshot(ownerUidQ, (snap) => {
    console.debug('[owner query] uid changes=', snap.docChanges().length);
    applyQueryChanges(snap, ownerUidProjects, 'owner');
    scheduleDiscoveryEmit('owner-uid');
  }, (err) => markDiscoverySourceError('owner-uid', 'Owner UID projects realtime recovery warning:', err)));

  const ownerEmailQ = query(collection(db, 'projects'), where('ownerEmail', '==', email));
  unsubs.push(onSnapshot(ownerEmailQ, (snap) => {
    console.debug('[owner query] email changes=', snap.docChanges().length);
    applyQueryChanges(snap, ownerEmailProjects, 'owner');
    scheduleDiscoveryEmit('owner-email');
  }, (err) => markDiscoverySourceError('owner-email', 'Owner email projects realtime recovery warning:', err)));

  return () => {
    cancelled = true;
    refreshSeq++;
    if (emitTimer) clearTimeout(emitTimer);
    unsubs.forEach((u) => u());
  };
}

async function writeProjectMemberDocs(
  projectId: string,
  member: { uid?: string | null; email: string; role: string; active?: boolean; assignedAt?: number; displayName?: string }
): Promise<void> {
  const normalizedEmail = normalizeEmail(member.email);
  if (!projectId || !normalizedEmail) return;

  const payload = {
    ...(member.uid ? { uid: member.uid } : {}),
    ...(member.displayName ? { displayName: member.displayName } : {}),
    email: normalizedEmail,
    role: member.role,
    active: member.active !== false,
    assignedAt: member.assignedAt || Date.now(),
    updatedAt: Date.now()
  };

  const currentUser = getCurrentRealFirebaseUser();
  const isSelfMaterialization = Boolean(
    member.uid
    && currentUser?.uid === member.uid
    && normalizeEmail(currentUser?.email) === normalizedEmail
  );

  // An invited VIEWER/EDITOR is allowed by Firestore Rules to materialize only
  // their UID document from the already-authorized email document. Do not make them
  // rewrite the email document first, because that write is ADMIN-only.
  const ids = isSelfMaterialization
    ? new Set<string>([String(member.uid)])
    : new Set<string>([normalizedEmail, ...(member.uid ? [member.uid] : [])]);
  for (const id of ids) {
    await setDoc(doc(db, 'projects', projectId, 'members', id), payload, { merge: true });
  }
}

function notifyAuthListeners(user: User | null) {
  authListeners.forEach(cb => {
    try { cb(user); } catch (_) {}
  });
}

export async function ensureAuth(): Promise<void> {
  // Firestore sync is identity-bound. Never fabricate an offline user or anonymous identity.
  // Firestore's persistent cache remains available while signed out/offline, but Cloud writes wait for real Google Auth.
  return;
}

export type EmulatorTestAccountKind = 'ADMIN' | 'EDITOR' | 'VIEWER';

const emulatorTestAccounts: Record<EmulatorTestAccountKind, { email: string; password: string; displayName: string }> = {
  ADMIN: { email: 'admin@hnl.test', password: 'HNL-Emulator-123!', displayName: 'DEV Admin' },
  EDITOR: { email: 'editor@hnl.test', password: 'HNL-Emulator-123!', displayName: 'DEV Editor' },
  VIEWER: { email: 'viewer@hnl.test', password: 'HNL-Emulator-123!', displayName: 'DEV Viewer' },
};

/** DEV Emulator-only deterministic accounts. Never enabled against live Firebase. */
export async function signInWithEmulatorTestAccount(kind: EmulatorTestAccountKind): Promise<User> {
  if (!FIREBASE_EMULATOR_ENABLED || APP_ENVIRONMENT !== 'DEV') {
    throw new Error('DEV Emulator test accounts are disabled outside Firebase Emulator mode.');
  }
  const account = emulatorTestAccounts[kind];
  if (!account) throw new Error(`Unknown DEV Emulator test account: ${kind}`);

  await fbSignOut(auth).catch(() => {});
  let user: User;
  try {
    user = (await signInWithEmailAndPassword(auth, account.email, account.password)).user;
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code !== 'auth/user-not-found' && code !== 'auth/invalid-credential') throw err;
    user = (await createUserWithEmailAndPassword(auth, account.email, account.password)).user;
  }
  if (user.displayName !== account.displayName) {
    await updateProfile(user, { displayName: account.displayName }).catch(() => {});
  }
  await saveUserProfileToCloud(user).catch((profileErr) => {
    console.warn('[Firebase DEV Emulator] Could not save test profile:', profileErr);
  });
  notifyAuthListeners(user);
  return user;
}

export async function signInWithGoogle(): Promise<User | null> {
  // On isolated DEV Backup preview only: mobile redirect crosses a web.app
  // origin boundary and can fail with third-party storage restrictions.
  // Desktop uses popup already; enable that existing SDK path on this preview
  // host only. Keep PROD/DEV main/DEV Backup LIVE/APK/EXE auth unchanged.
  const isPr375DevBackupPreview = APP_ENVIRONMENT === 'DEV' &&
    firebaseConfig.projectId === 'hnl-qltc-dev-backup' &&
    typeof window !== 'undefined' &&
    /^hnl-qltc-dev-backup--pr375auth-[a-z0-9-]+\.web\.app$/i.test(window.location.hostname);
  // Mobile browsers are less reliable with Firebase popup auth: the popup can open
  // and return focus without settling the original promise. Redirect is the stable
  // mobile path; desktop keeps popup for faster sign-in without page navigation.
  if (isFirebaseConfigured) {
    try {
      const provider = new GoogleAuthProvider();
      // Always force the Google account chooser, including Android/mobile redirect.
      // Firebase signOut clears Firebase Auth, but the WebView/browser Google session
      // can remain signed in; without this the next redirect may silently reuse it.
      provider.setCustomParameters({ prompt: 'select_account' });
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const mobileLike = typeof navigator !== 'undefined' && (
        Boolean((navigator as any).userAgentData?.mobile) ||
        /Android|iPhone|iPad|iPod|Mobile/i.test(ua)
      );
      if (mobileLike && !isPr375DevBackupPreview) {
        await signInWithRedirect(auth, provider);
        return null;
      }
      const result = await signInWithPopup(auth, provider);
      await saveUserProfileToCloud(result.user).catch((profileErr) => {
        console.warn('Could not save Google profile after sign-in:', profileErr);
      });
      notifyAuthListeners(result.user);
      return result.user;
    } catch (err: any) {
      const code = err?.code || '';
      const msg = err?.message || '';
      // If error is invalid API key or configuration error, fall back to local mock authentication
      if (code.includes('api-key') || code.includes('invalid-api-key') || msg.includes('api-key-not-valid') || code.includes('configuration-not-found')) {
        console.warn('Firebase API Key is not valid or project is not configured in Google Cloud. Falling back to local offline user authentication:', err);
      } else {
        console.error('Google Sign-In Error:', err);
        if (isPr375DevBackupPreview && (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')) {
          throw new Error('Trình duyệt chặn cửa sổ Google. Mở link Preview bằng Chrome/Safari bên ngoài ứng dụng.');
        }
        throw err;
      }
    }
  }

  // Never impersonate a Google identity locally. Offline mode may use cached project data,
  // but Cloud permissions/sync resume only after a real Firebase Google login succeeds.
  throw new Error('Không thể đăng nhập Google/Firebase. Hãy kiểm tra cấu hình Firebase hoặc kết nối mạng.');
}

export async function signOutGoogle(): Promise<void> {
  try {
    if (isFirebaseConfigured) {
      await fbSignOut(auth).catch(() => {});
    }
  } catch (err: any) {
    console.warn('Google Sign-Out Error:', err);
  } finally {
    // Explicit sign-out revokes the local offline identity lease. Cached project-role
    // records may stay for future signed-in recovery, but they cannot be used without
    // a matching remembered/real Firebase identity.
    clearRememberedVerifiedAuthIdentity();
    notifyAuthListeners(null);
  }
}

function toFirebaseAuthStatus(user: User | null) {
  return {
    authenticated: Boolean(user && !user.isAnonymous && user.email),
    email: user?.email || undefined,
    name: user?.displayName || undefined,
    picture: user?.photoURL || undefined,
  };
}

export function getFirebaseAuthStatus() {
  return toFirebaseAuthStatus(getCurrentFirebaseUser());
}

export function subscribeToFirebaseAuthStatus(callback: (status: { authenticated: boolean; email?: string; name?: string; picture?: string }) => void) {
  return onAuthUserChanged((user) => callback(toFirebaseAuthStatus(user)));
}

export const signInWithGoogleAccount = signInWithGoogle;
export const signOutFirebaseAccount = signOutGoogle;

export function getCurrentFirebaseUser(): User | null {
  return getCurrentAppUser();
}

export function getCurrentRealFirebaseUser(): User | null {
  const user = auth.currentUser;
  if (!user || user.isAnonymous || !user.email) return null;
  if (FIREBASE_EMULATOR_ENABLED && APP_ENVIRONMENT === 'DEV') return user;
  const hasGoogleProvider = user.providerData?.some((provider) => provider.providerId === 'google.com');
  return hasGoogleProvider ? user : null;
}

export function subscribeToFirebaseAuthSettled(callback: (user: User | null) => void): () => void {
  // Unlike onAuthUserChanged(), this does not emit auth.currentUser synchronously.
  // Firebase invokes onAuthStateChanged only after the initial persisted Auth state has
  // been restored, which prevents the signed-out screen from flashing before a saved
  // Google session is known. Subsequent sign-in/sign-out changes keep flowing here.
  return onAuthStateChanged(auth, callback);
}

export function onAuthUserChanged(callback: (user: User | null) => void): () => void {
  authListeners.push(callback);
  
  // Initial callback with current user
  const initial = getCurrentFirebaseUser();
  try {
    callback(initial);
  } catch (_) {}

  const fbUnsub = onAuthStateChanged(auth, (user) => {
    callback(user);
  });

  return () => {
    const idx = authListeners.indexOf(callback);
    if (idx !== -1) authListeners.splice(idx, 1);
    fbUnsub();
  };
}

export async function fetchProjectMembersFromCloud(projectId: string): Promise<any[]> {
  if (!projectId) return [];
  try {
    const colRef = collection(db, 'projects', projectId, 'members');
    const snapshot = await getDocs(colRef);
    const byEmail = new Map<string, any>();
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const email = normalizeEmail(data?.email || (docSnap.id.includes('@') ? docSnap.id : ''));
      if (!email) return;
      const candidate = { id: docSnap.id, ...data, email };
      const existing = byEmail.get(email);
      const candidateCanonical = docSnap.id.toLowerCase() === email;
      const existingCanonical = String(existing?.id || '').toLowerCase() === email;
      if (!existing || candidateCanonical || (!existingCanonical && Number(data?.updatedAt || 0) >= Number(existing?.updatedAt || 0))) {
        byEmail.set(email, candidate);
      }
    });
    return Array.from(byEmail.values());
  } catch (err) {
    console.warn('Error fetching cloud project members:', err);
    return [];
  }
}

export interface ProjectEmailAccessInfo {
  projectId: string;
  email: string;
  role: 'ADMIN' | 'EDITOR' | 'VIEWER' | null;
  active: boolean;
  isOwner: boolean;
  ownerEmail?: string;
}

/**
 * Read one target email across one project. The canonical email member is preferred;
 * a narrow legacy email query is used only when old UID-only membership still exists.
 */
export async function fetchProjectEmailAccessFromCloud(
  projectId: string,
  email: string,
): Promise<ProjectEmailAccessInfo> {
  const normalizedEmail = normalizeEmail(email);
  if (!projectId || !normalizedEmail) {
    return { projectId, email: normalizedEmail, role: null, active: false, isOwner: false };
  }

  const projectSnap = await getDocFromServer(doc(db, 'projects', projectId));
  if (!projectSnap.exists() || projectSnap.data()?.deleted === true) {
    return { projectId, email: normalizedEmail, role: null, active: false, isOwner: false };
  }

  const projectData = projectSnap.data();
  const ownerEmail = normalizeEmail(projectData?.ownerEmail);
  if (ownerEmail && ownerEmail === normalizedEmail) {
    return { projectId, email: normalizedEmail, role: 'ADMIN', active: true, isOwner: true, ownerEmail };
  }

  const canonicalSnap = await getDocFromServer(doc(db, 'projects', projectId, 'members', normalizedEmail));
  if (canonicalSnap.exists()) {
    const data = canonicalSnap.data();
    if (data?.active === false) {
      return { projectId, email: normalizedEmail, role: null, active: false, isOwner: false, ownerEmail: ownerEmail || undefined };
    }
    return {
      projectId,
      email: normalizedEmail,
      role: normalizeProjectRole(data?.role),
      active: true,
      isOwner: false,
      ownerEmail: ownerEmail || undefined,
    };
  }

  const legacySnap = await getDocsFromServer(query(
    collection(db, 'projects', projectId, 'members'),
    where('email', '==', normalizedEmail),
    limit(10),
  ));
  let legacy: any = null;
  legacySnap.forEach((item) => {
    const data = item.data();
    if (data?.active === false) return;
    if (!legacy || Number(data?.updatedAt || 0) >= Number(legacy?.updatedAt || 0)) {
      legacy = data;
    }
  });

  return {
    projectId,
    email: normalizedEmail,
    role: legacy ? normalizeProjectRole(legacy.role) : null,
    active: Boolean(legacy),
    isOwner: false,
    ownerEmail: ownerEmail || undefined,
  };
}


function normalizeProjectRole(role?: string | null): 'ADMIN' | 'EDITOR' | 'VIEWER' {
  const value = String(role || 'VIEWER').toUpperCase();
  if (value === 'ADMIN') return 'ADMIN';
  if (value === 'EDITOR' || value === 'ENGINEER') return 'EDITOR';
  return 'VIEWER';
}

function strongerProjectRole(a?: string | null, b?: string | null): 'ADMIN' | 'EDITOR' | 'VIEWER' {
  const rank: Record<'ADMIN' | 'EDITOR' | 'VIEWER', number> = { VIEWER: 1, EDITOR: 2, ADMIN: 3 };
  const ra = normalizeProjectRole(a);
  const rb = normalizeProjectRole(b);
  return rank[ra] >= rank[rb] ? ra : rb;
}

export interface CanonicalMemberTransferResult {
  transferred: number;
  preservedExisting: number;
  adminDowngradedToEngineer: number;
  skippedInactive: number;
}

/**
 * Copy active member access from a duplicate/source project to the canonical target.
 *
 * Security rule:
 * - Current user must be ADMIN on the canonical target.
 * - Existing target roles are never downgraded.
 * - A source-only ADMIN is transferred as EDITOR unless that email is already ADMIN
 *   on the target. This prevents an accidental personal duplicate from granting itself
 *   ADMIN over the organisation's canonical project.
 *
 * The source project/member documents are NOT deleted.
 */
export async function transferProjectMembersToCanonical(
  sourceProjectId: string,
  targetProjectId: string
): Promise<CanonicalMemberTransferResult> {
  if (!sourceProjectId || !targetProjectId || sourceProjectId === targetProjectId) {
    return { transferred: 0, preservedExisting: 0, adminDowngradedToEngineer: 0, skippedInactive: 0 };
  }

  const user = getCurrentRealFirebaseUser();
  if (!user) throw new Error('Cần đăng nhập Google để chuyển thành viên.');

  const targetRole = await fetchProjectUserRoleFromCloud(targetProjectId, user);
  if (!targetRole.allowed || targetRole.role !== 'ADMIN') {
    throw new Error('Cần quyền ADMIN trên dự án chính để chuyển thành viên.');
  }

  const [sourceMembers, targetMembers] = await Promise.all([
    fetchProjectMembersFromCloud(sourceProjectId),
    fetchProjectMembersFromCloud(targetProjectId),
  ]);

  const targetByEmail = new Map<string, any>();
  targetMembers.forEach((member) => {
    const email = normalizeEmail(member?.email);
    if (email && member?.active !== false) targetByEmail.set(email, member);
  });

  const sourceByEmail = new Map<string, any>();
  sourceMembers.forEach((member) => {
    const email = normalizeEmail(member?.email);
    if (!email) return;
    const existing = sourceByEmail.get(email);
    if (!existing || Number(member?.updatedAt || 0) >= Number(existing?.updatedAt || 0)) {
      sourceByEmail.set(email, member);
    }
  });

  let transferred = 0;
  let preservedExisting = 0;
  let adminDowngradedToEngineer = 0;
  let skippedInactive = 0;

  for (const [email, member] of sourceByEmail.entries()) {
    if (member?.active === false) {
      skippedInactive++;
      continue;
    }

    const existingTarget = targetByEmail.get(email);
    let incomingRole = normalizeProjectRole(member?.role);
    if (!existingTarget && incomingRole === 'ADMIN') {
      // A duplicate project's owner/admin must not silently become ADMIN of the
      // canonical project. The canonical ADMIN can promote them afterwards.
      incomingRole = 'EDITOR';
      adminDowngradedToEngineer++;
    }
    const finalRole = existingTarget
      ? strongerProjectRole(existingTarget?.role, incomingRole)
      : incomingRole;

    if (existingTarget && normalizeProjectRole(existingTarget?.role) === finalRole) {
      preservedExisting++;
    }

    await saveProjectMemberToCloud(targetProjectId, {
      email,
      uid: member?.uid,
      role: finalRole,
      assignedAt: Number(member?.assignedAt || Date.now()),
    });
    transferred++;
  }

  return { transferred, preservedExisting, adminDowngradedToEngineer, skippedInactive };
}

/**
 * Mark a duplicate/source project as an archive that redirects to the canonical ID.
 * No source data, photos, chat or audit history is deleted.
 *
 * The current user must be ADMIN on the source project and must at least have access
 * to the target project. This supports the common recovery case where a user owns an
 * accidental duplicate but is only EDITOR on the organisation's canonical project.
 */
export async function markProjectMergedIntoCloud(
  sourceProjectId: string,
  targetProjectId: string
): Promise<void> {
  if (!sourceProjectId || !targetProjectId || sourceProjectId === targetProjectId) return;
  const user = getCurrentRealFirebaseUser();
  if (!user || !user.email) throw new Error('Cần đăng nhập Google để hợp nhất projectId.');

  const [sourceRole, targetRole, sourceSnap, targetSnap] = await Promise.all([
    fetchProjectUserRoleFromCloud(sourceProjectId, user),
    fetchProjectUserRoleFromCloud(targetProjectId, user),
    getDoc(doc(db, 'projects', sourceProjectId)),
    getDoc(doc(db, 'projects', targetProjectId)),
  ]);

  if (!sourceRole.allowed || sourceRole.role !== 'ADMIN') {
    throw new Error('Cần quyền ADMIN trên ID nguồn để đánh dấu dự án đã hợp nhất.');
  }
  if (!targetRole.allowed) {
    throw new Error('Tài khoản hiện tại chưa có quyền truy cập ID dự án chính.');
  }
  if (!sourceSnap.exists() || !targetSnap.exists()) {
    throw new Error('Không tìm thấy một trong hai projectId trên Cloud.');
  }

  await setDoc(doc(db, 'projects', sourceProjectId), {
    canonicalProjectId: targetProjectId,
    mergedIntoProjectId: targetProjectId,
    mergedAt: serverTimestamp(),
    mergedByUid: user.uid,
    mergedByEmail: normalizeEmail(user.email),
    updatedAt: Date.now(),
  }, { merge: true });
}

export function subscribeProjectMembersRealtime(projectId: string, onUpdate: (members: any[]) => void): () => void {
  if (!projectId) return () => {};
  let disposed = false;
  let snapshotUnsub: (() => void) | null = null;

  const attach = (user: User | null) => {
    snapshotUnsub?.();
    snapshotUnsub = null;
    if (disposed || !user) return;
    snapshotUnsub = onSnapshot(collection(db, 'projects', projectId, 'members'), (snap) => {
      const byEmail = new Map<string, any>();
      snap.docs.forEach((d) => {
        const data = d.data();
        const email = normalizeEmail(data?.email || (d.id.includes('@') ? d.id : ''));
        if (!email) return;
        const candidate = { id: d.id, ...data, email };
        const existing = byEmail.get(email);
        const candidateCanonical = d.id.toLowerCase() === email;
        const existingCanonical = String(existing?.id || '').toLowerCase() === email;
        if (!existing || candidateCanonical || (!existingCanonical && Number(data?.updatedAt || 0) >= Number(existing?.updatedAt || 0))) {
          byEmail.set(email, candidate);
        }
      });
      if (!disposed) onUpdate(Array.from(byEmail.values()));
    }, (err) => console.warn('Project members realtime error:', err));
  };

  attach(getCurrentRealFirebaseUser());
  const authUnsub = onAuthStateChanged(auth, attach);
  return () => {
    disposed = true;
    snapshotUnsub?.();
    authUnsub();
  };
}

export interface ProjectRoleInfo {
  allowed: boolean;
  role: 'ADMIN' | 'EDITOR' | 'VIEWER';
  isCloudSynced: boolean;
  ownerUid?: string;
  ownerEmail?: string;
  isOwner?: boolean;
  pinResetEpoch?: number;
  // `verified` means Firestore answered authoritatively, including an authoritative
  // VIEWER/deny result. `unavailable` means the network/backend could not verify the
  // role and MUST NOT downgrade a previously verified offline lease.
  verification: 'verified' | 'unavailable';
  projectDeleted?: boolean;
}

export async function fetchProjectUserRoleFromCloud(
  projectId: string,
  user: User | null,
  options: { allowDeletedProject?: boolean } = {},
): Promise<ProjectRoleInfo> {
  if (!projectId || !user) {
    return { allowed: false, role: 'VIEWER', isCloudSynced: false, verification: 'unavailable' };
  }

  try {
    // 1. Fetch project document to check ownerUid and ownerEmail.
    // Firestore rules now allow the stored ownerEmail to recover ADMIN even if UID changed.
    const projectSnap = await getDocFromServer(doc(db, 'projects', projectId));
    let pOwnerUid: string | undefined;
    let pOwnerEmail: string | undefined;

    if (projectSnap.exists()) {
      const pData = projectSnap.data();
      pOwnerUid = pData?.ownerUid;
      pOwnerEmail = normalizeEmail(pData?.ownerEmail);

      if (pData?.deleted === true && !options.allowDeletedProject) {
        return { allowed: false, role: 'VIEWER', isCloudSynced: true, ownerUid: pOwnerUid, ownerEmail: pOwnerEmail, isOwner: false, verification: 'verified', projectDeleted: true };
      }

      if (pData) {
        // Company SUPER ADMIN may open every existing Cloud project without being added
        // to projects/{projectId}/members. This does not transfer project ownership.
        if (isSuperAdminEmail(user.email)) {
          return { allowed: true, role: 'ADMIN', isCloudSynced: true, ownerUid: pData.ownerUid, ownerEmail: pData.ownerEmail, isOwner: false, verification: 'verified' };
        }
        // Direct UID match -> Project Owner (ADMIN)
        if (pData.ownerUid && pData.ownerUid === user.uid) {
          return { allowed: true, role: 'ADMIN', isCloudSynced: true, ownerUid: pData.ownerUid, ownerEmail: pData.ownerEmail, isOwner: true, verification: 'verified' };
        }
        // Direct Email match -> Project Owner (ADMIN)
        if (pOwnerEmail && normalizeEmail(user.email) && pOwnerEmail === normalizeEmail(user.email)) {
          return { allowed: true, role: 'ADMIN', isCloudSynced: true, ownerUid: pData.ownerUid || user.uid, ownerEmail: pData.ownerEmail, isOwner: true, verification: 'verified' };
        }
      }
    }

    // 2. Fetch direct member documents by UID and normalized email.
    // Avoid collection-wide reads because Firestore rules cannot authorize a broad members scan.
    for (const memberDocId of getMemberDocIdsForUser(user)) {
      const memberSnap = await getDocFromServer(doc(db, 'projects', projectId, 'members', memberDocId));
      if (memberSnap.exists()) {
        const mData = memberSnap.data();
        if (mData && mData.active === false) {
          return { allowed: false, role: 'VIEWER', isCloudSynced: true, ownerUid: pOwnerUid, ownerEmail: pOwnerEmail, isOwner: false, verification: 'verified' };
        }
        const role = normalizeProjectRole(mData?.role);
        return { allowed: true, role, isCloudSynced: true, ownerUid: pOwnerUid, ownerEmail: pOwnerEmail, isOwner: role === 'ADMIN', pinResetEpoch: Number(mData?.pinResetEpoch || 0), verification: 'verified' };
      }
    }

    // If project exists on Cloud with an ownerUid or members, but user is not listed -> VIEWER
    if (projectSnap.exists() && (projectSnap.data()?.ownerUid || projectSnap.data()?.ownerEmail)) {
      return { allowed: false, role: 'VIEWER', isCloudSynced: true, ownerUid: pOwnerUid, ownerEmail: pOwnerEmail, isOwner: false, verification: 'verified' };
    }

    // Default safe role: VIEWER (never fail-open to EDITOR)
    return { allowed: false, role: 'VIEWER', isCloudSynced: false, ownerUid: pOwnerUid, ownerEmail: pOwnerEmail, isOwner: false, verification: 'verified' };
  } catch (err) {
    console.warn('Error fetching project user role from cloud; role verification unavailable, preserving any matching offline lease:', err);
    return { allowed: false, role: 'VIEWER', isCloudSynced: false, verification: 'unavailable' };
  }
}

export function subscribeProjectUserRoleRealtime(
  projectId: string,
  user: User,
  onUpdate: (info: ProjectRoleInfo) => void
): () => void {
  if (!projectId || !user?.uid) return () => {};
  let cancelled = false;
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let rootSignature = '';
  const memberSignatures = new Map<string, string>();

  const refresh = async (reason: string) => {
    const mySeq = ++seq;
    console.debug('[role refresh]', projectId, reason);
    const info = await fetchProjectUserRoleFromCloud(projectId, user);
    if (!cancelled && mySeq === seq) onUpdate(info);
  };
  const scheduleRefresh = (reason: string) => {
    if (cancelled) return;
    seq++;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void refresh(reason);
    }, 140);
  };

  const unsubs: Array<() => void> = [];
  unsubs.push(onSnapshot(doc(db, 'projects', projectId), (snap) => {
    const data = snap.exists() ? snap.data() : {};
    // Ignore root changes that only touch updatedAt/sync metadata. Ownership/deleted
    // are the only root fields that can affect the effective role.
    const nextSignature = JSON.stringify([
      snap.exists(),
      data?.deleted === true,
      String(data?.ownerUid || ''),
      normalizeEmail(data?.ownerEmail),
    ]);
    if (nextSignature !== rootSignature) {
      rootSignature = nextSignature;
      scheduleRefresh('project-owner');
    }
  }, (err) => console.warn('Role project listener warning:', err)));

  for (const memberId of getMemberDocIdsForUser(user)) {
    unsubs.push(onSnapshot(doc(db, 'projects', projectId, 'members', memberId), (snap) => {
      const data = snap.exists() ? snap.data() : {};
      const nextSignature = JSON.stringify([
        snap.exists(),
        data?.active !== false,
        String(data?.role || ''),
        String(data?.uid || ''),
        normalizeEmail(data?.email),
      ]);
      if (memberSignatures.get(memberId) !== nextSignature) {
        memberSignatures.set(memberId, nextSignature);
        scheduleRefresh(`member:${memberId}`);
      }
    }, (err) => console.warn('Role member listener warning:', err)));
  }

  scheduleRefresh('initial');
  return () => {
    cancelled = true;
    seq++;
    if (timer) clearTimeout(timer);
    unsubs.forEach((u) => u());
  };
}

/**
 * Claim or recover ownership for projects lacking an owner or matching the owner email
 */
export async function claimProjectOwnership(
  projectId: string,
  user: User,
  projectName = 'Dự án'
): Promise<{ success: boolean; message: string }> {
  if (!projectId || !user) {
    return { success: false, message: 'Thiếu thông tin dự án hoặc tài khoản Google.' };
  }
  try {
    const projRef = doc(db, 'projects', projectId);
    const snap = await getDoc(projRef);
    const userEmail = user.email ? user.email.trim().toLowerCase() : '';

    if (!snap.exists()) {
      // Create new project metadata with current user as owner
      await setDoc(projRef, {
        id: projectId,
        name: projectName || projectId,
        ownerUid: user.uid,
        ownerEmail: userEmail,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: true });
      return { success: true, message: 'Đã khởi tạo quyền Chủ Sở Hữu (ADMIN) thành công!' };
    }

    const pData = snap.data();
    const existingOwnerUid = pData?.ownerUid;
    const existingOwnerEmail = pData?.ownerEmail ? pData.ownerEmail.trim().toLowerCase() : '';

    // Allow claim if:
    // 1. No ownerUid or ownerEmail assigned yet (orphaned/unowned project)
    // 2. Or existing ownerEmail matches current user email
    if (!existingOwnerUid || (existingOwnerEmail && userEmail && existingOwnerEmail === userEmail)) {
      await setDoc(projRef, {
        ownerUid: user.uid,
        ownerEmail: userEmail || existingOwnerEmail,
        updatedAt: Date.now()
      }, { merge: true });
      return { success: true, message: 'Đã khôi phục quyền Chủ Sở Hữu (ADMIN) thành công!' };
    } else {
      return {
        success: false,
        message: 'Dự án này đã có Chủ sở hữu khác trên Cloud. Vui lòng liên hệ Admin của dự án để được cấp quyền.'
      };
    }
  } catch (err: any) {
    return { success: false, message: 'Lỗi khôi phục quyền: ' + (err?.message || err) };
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {},
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface CloudProjectRecord {
  id: string;
  name: string;
  syncCode?: string;
  updatedAt: number;
  updatedBy?: string;
  data: any;
}

export interface FirestoreCachedProjectSnapshot {
  projectId: string;
  found: boolean;
  metadata: {
    projectName: string;
    contractorName: string;
    inspectorName: string;
    projectLocation: string;
    updatedAt: number;
  };
  data: Record<string, any[]>;
  recordCount: number;
}

/**
 * Hydrate the UI from Firestore's official persistent cache only.
 *
 * Security note: the caller MUST resolve an identity-bound project role/lease before
 * rendering this snapshot, because Firestore's on-device cache is shared by the web
 * app origin. This function never consults localStorage/localforage business arrays.
 */
export async function loadProjectFromFirestoreCache(projectId: string): Promise<FirestoreCachedProjectSnapshot> {
  const emptyData: Record<string, any[]> = Object.fromEntries(REALTIME_COLLECTIONS.map(({ stateKey }) => [stateKey, []]));
  if (!projectId) {
    return {
      projectId,
      found: false,
      metadata: { projectName: '', contractorName: '', inspectorName: '', projectLocation: '', updatedAt: 0 },
      data: emptyData,
      recordCount: 0,
    };
  }

  let meta: any = null;
  try {
    const metaSnap = await getDocFromCache(doc(db, 'projects', projectId));
    if (metaSnap.exists()) meta = metaSnap.data();
  } catch (_) {}

  let recordCount = 0;
  const data: Record<string, any[]> = { ...emptyData };
  await Promise.all(REALTIME_COLLECTIONS.map(async ({ cloudName, stateKey }) => {
    try {
      const snap = await getDocsFromCache(collection(db, 'projects', projectId, cloudName));
      const list = snap.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .filter((item: any) => item?.deleted !== true && !item?.deletedAt);
      if (stateKey === 'floorPlans') list.sort((a: any, b: any) => Number(a.order || 0) - Number(b.order || 0));
      if (stateKey === 'workVolumes') list.sort(compareWorkVolumeManualOrder);
      data[stateKey] = list;
      recordCount += list.length;
    } catch (_) {
      data[stateKey] = [];
    }
  }));

  return {
    projectId,
    found: Boolean(meta) || recordCount > 0,
    metadata: {
      projectName: String(meta?.name || ''),
      contractorName: String(meta?.contractorName || ''),
      inspectorName: String(meta?.inspectorName || ''),
      projectLocation: String(meta?.projectLocation || ''),
      updatedAt: cloudTimestampToMillis(meta?.updatedAt),
    },
    data,
    recordCount,
  };
}

export interface CloudBackupRecord {
  id: string;
  backupName: string;
  createdAt: string;
  projectCount: number;
  projects: any[];
  ownerUid?: string | null;
}

/**
 * Extracts payload data dictionary uniformly from legacy flat format or new payload format
 */
export function getCloudPayload(record: any): Record<string, string> | null {
  if (!record) return null;
  if (record.data && record.data.payload && typeof record.data.payload === 'object') {
    return record.data.payload;
  }
  if (record.payload && typeof record.payload === 'object') {
    return record.payload;
  }
  if (record.data && typeof record.data === 'object') {
    const copy = { ...record.data };
    delete copy.id;
    delete copy.name;
    delete copy.syncCode;
    delete copy.updatedAt;
    delete copy.updatedBy;
    delete copy.contractorName;
    delete copy.inspectorName;
    return copy;
  }
  return null;
}

/**
 * Helper to compress or sanitize base64 images so cloud backup payloads stay within Firestore limits
 */
export function sanitizePayloadForCloud(obj: any): any {
  if (obj === undefined) return null;
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizePayloadForCloud).filter(item => item !== undefined);

  const copy: Record<string, any> = {};
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val === undefined) {
      continue; // Skip undefined values
    } else if (typeof val === 'string' && val.startsWith('data:image/') && val.length > 50000) {
      // Large base64 image: truncate to lightweight metadata so cloud backup doesn't crash
      copy[key] = '[IMAGE_OMITTED_FOR_CLOUD_SIZE_LIMIT]';
    } else if (typeof val === 'object' && val !== null) {
      copy[key] = sanitizePayloadForCloud(val);
    } else {
      copy[key] = val;
    }
  }
  return copy;
}

// Material norm writes carry complete records; replace their override/expression maps
// at the top level. Firestore merge:true recursively merges nonempty maps and
// would keep removed keys. Missing maps here mean the editor cleared all keys.
function businessRecordMergeOptions(subcollection: string, payload: Record<string, any>): SetOptions {
  // A room without formulas can still replace its main category. Its complete
  // category maps need the same field mask or Firestore keeps the old keys.
  if (subcollection === 'rooms') {
    return { mergeFields: roomCategoryMergePaths(payload).map(path=>new FieldPath(...path)) };
  }
  if (subcollection !== 'material_norms') return { merge: true };
  return { mergeFields: Object.keys(payload).map(key => new FieldPath(key)) };
}

function sanitizeSubcollectionItemForCloud(subcollection: string, item: any): any {
  const sanitized = sanitizePayloadForCloud(item);
  if (subcollection === 'material_norms' && sanitized && typeof sanitized === 'object') {
    for (const key of ['workCategoryNorms', 'workCategoryNormsById', 'inputExpressions', 'workCategoryChildCatalogIdsById']) {
      if (sanitized[key] === undefined) sanitized[key] = {};
    }
  }

  // Financial fields are stored in the ADMIN-only work_volume_financials collection.
  // Firestore cannot hide one field from a readable document, so unitPrice must never
  // be persisted inside work_volumes from schema v6 onward.
  if (subcollection === 'work_volumes' && sanitized && typeof sanitized === 'object') {
    delete sanitized.unitPrice;
    if (sanitized.inputExpressions && typeof sanitized.inputExpressions === 'object') {
      const businessExpressions = { ...sanitized.inputExpressions };
      delete businessExpressions.unitPrice;
      if (Object.keys(businessExpressions).length > 0) sanitized.inputExpressions = businessExpressions;
      else delete sanitized.inputExpressions;
    }
  }

  // Floor-plan binaries are uploaded by floorPlanImageSync.ts. When a user replaces
  // an existing drawing, never publish the intermediate local data/blob URL (or an
  // IMAGE_OMITTED marker) through the generic Firestore merge. Doing so can replace
  // the valid old cloud pointer before the new binary is actually available, making
  // another device temporarily show a blank/stale floor plan. Keep the previous cloud
  // image metadata until the dedicated binary upload atomically publishes the new one.
  if (subcollection === 'floor_plans') {
    // Derived display/cache metadata is device-local and must never become Cloud business data.
    for (const key of ['imageDisplayRevision', 'imageDisplaySource', 'imageOfflineStale']) {
      if (sanitized && typeof sanitized === 'object') delete sanitized[key];
    }
    const rawImageUrl = typeof item?.imageUrl === 'string' ? item.imageUrl.trim() : '';
    const hasLocalBinary = rawImageUrl.startsWith('data:image/') || rawImageUrl.startsWith('blob:');
    if (hasLocalBinary && sanitized && typeof sanitized === 'object') {
      for (const key of [
        'imageUrl',
        'driveFileId',
        'driveUrl',
        'cloudFileId',
        'storageProvider',
        'storagePath',
        'thumbnailPath',
        'storageMd5Hash',
        'storageEtag',
        'imageAssetId',
        'imageAssetOwnerFloorId',
        'imageMimeType',
        'imageFileSize',
        'imageRevision',
        'imageCloudRevision',
        'imageCloudSyncedAt',
      ]) {
        delete sanitized[key];
      }
    }
  }

  return sanitized;
}

export interface ProjectSharedSettings {
  superAdminUi?: {
    scalePercent?: number;
    checklistVisibility?: 'auto' | 'always';
    theme?: 'light' | 'dark' | 'system';
    primaryColor?: string;
    secondaryColor?: string;
    buttonSize?: 'compact' | 'standard' | 'large';
    iconSize?: 'small' | 'standard' | 'large';
    density?: 'compact' | 'standard' | 'comfortable';
    borderRadius?: 'square' | 'soft' | 'round';
    appDisplayName?: string;
    logoUrl?: string;
  };
  driveAutoSyncEnabled?: boolean;
  syncOptions?: {
    norms?: boolean;
    inventory?: boolean;
    workVolumes?: boolean;
    floorPlans?: boolean;
    defects?: boolean;
    roomProgress?: boolean;
    checklist?: boolean;
    crew?: boolean;
  };
  report?: Record<string, any>;
  workflow?: Record<string, any>;
  photoBackup?: Record<string, any>;
  trash?: {
    enabled?: boolean;
    retentionDays?: number;
  };
  /** Shared project hierarchy: Dự án → Khu/Khối → Tầng → Căn/Phòng. */
  structure?: ProjectStructureConfig;
  updatedAt?: number;
  updatedByUid?: string;
  updatedByEmail?: string;
}

export async function fetchProjectSharedSettingsSnapshot(projectId: string, serverOnly = true): Promise<ProjectSharedSettings | null> {
  if (!projectId) return null;
  await ensureAuth();
  const ref = doc(db, 'projects', projectId, 'settings', 'shared');
  const snap = serverOnly ? await getDocFromServer(ref) : await getDoc(ref);
  if(serverOnly&&(snap.metadata.fromCache||snap.metadata.hasPendingWrites))throw Error('Cài đặt dự án chưa được máy chủ xác nhận.');
  return snap.exists() ? (snap.data() as ProjectSharedSettings) : null;
}

export async function saveProjectSharedSettings(projectId: string, patch: Partial<ProjectSharedSettings>): Promise<void> {
  if (!projectId) return;
  const user = getCurrentRealFirebaseUser();
  if (!user || !user.email) return;
  await setDoc(doc(db, 'projects', projectId, 'settings', 'shared'), sanitizePayloadForCloud({
    ...patch,
    updatedAt: Date.now(),
    updatedByUid: user.uid,
    updatedByEmail: normalizeEmail(user.email),
    updatedByDeviceId: getDeviceId(),
    updatedByDeviceName: getDeviceName(),
  }), { merge: true });
}

/** Rename only the named group, with server acknowledgement and exact settings CAS. */
export async function commitQuickStructureGroupRename(projectId:string,request:QuickGroupRenameRequest):Promise<ProjectStructureConfig>{
  const user=getCurrentRealFirebaseUser();
  if(!projectId||projectId.includes('/')||!user||!user.email||(typeof navigator!=='undefined'&&!navigator.onLine))throw Error('Cần đăng nhập và online để đổi tên Khu/Khối.');
  const role=await fetchProjectUserRoleFromCloud(projectId,user);
  if(role.verification!=='verified'||!role.allowed||role.role!=='ADMIN')throw Error('Chỉ ADMIN đã xác minh được đổi tên Khu/Khối.');
  const ref=doc(db,'projects',projectId,'settings','shared');
  const next=await runTransaction(db,async tx=>{
    const snap=await tx.get(ref);
    if(!snap.exists()||!snap.data().structure)throw Error('Chưa tải được cấu trúc Cloud.');
    const shared=snap.data();
    if(Object.keys(shared.structureGroupDeleteLocks||{}).length||shared.structureGroupDeletedIds?.includes(request.groupId))throw Error('Khu/Khối đang xử lý Thùng rác. Chưa đổi tên.');
    const updated=planQuickGroupRename(normalizeStructureGroupConfig(shared.structure),request);
    tx.update(ref,sanitizePayloadForCloud({structure:updated,updatedAt:Date.now(),updatedByUid:user.uid,updatedByEmail:normalizeEmail(user.email),updatedByDeviceId:getDeviceId(),updatedByDeviceName:getDeviceName()}));
    return updated;
  },{maxAttempts:3});
  void saveProjectAuditLog(projectId,{module:'structure',action:'UPDATE',recordId:request.groupId,description:'Đổi tên Khu/Khối: '+request.name.trim(),actorRole:'ADMIN'}).catch(err=>console.warn('Structure rename audit warning',err));
  return next;
}

export function subscribeProjectSharedSettings(projectId: string, onUpdate: (settings: ProjectSharedSettings) => void): () => void {
  if (!projectId) return () => {};
  let disposed = false;
  let snapshotUnsub: (() => void) | null = null;

  const attach = (user: User | null) => {
    snapshotUnsub?.();
    snapshotUnsub = null;
    if (disposed || !user) return;
    snapshotUnsub = onSnapshot(doc(db, 'projects', projectId, 'settings', 'shared'), (snap) => {
      if (!disposed && snap.exists()) onUpdate(snap.data() as ProjectSharedSettings);
    }, (err) => console.warn('Project shared settings realtime error:', err));
  };

  attach(getCurrentRealFirebaseUser());
  const authUnsub = onAuthStateChanged(auth, attach);
  return () => {
    disposed = true;
    snapshotUnsub?.();
    authUnsub();
  };
}

/**
 * Cách 2 is a server-acknowledged CAS, separate from local-first diff autosave.
 * Both room version and measured floor-source calibration are read in the SAME
 * Firestore transaction. On conflict/offline/rule rejection nothing is written.
 * No Firestore paths, schema, accepted fields, legacy geometry or IDs are changed.
 */
export async function commitDirectHighlightCas(projectId: string, request: DirectHighlightCommitRequest, notificationIntent?:'USER_UPDATE'): Promise<RoomProgressItem> {
  const user = getCurrentRealFirebaseUser();
  if (!projectId || !user) throw new Error('Cần đăng nhập và kết nối Firestore để xác nhận Highlight Cách 2.');
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('Đang offline. Bản nháp được giữ; hãy kết nối lại trước khi xác nhận.');
  const role = await fetchProjectUserRoleFromCloud(projectId, user);
  if (role.verification !== 'verified' || !role.allowed || role.role !== 'ADMIN') {
    throw new Error('Chỉ ADMIN có quyền đã được máy chủ xác minh mới được ghi Highlight và khối lượng.');
  }
  if (request.target === 'total') throw new Error('Cách 1 chỉ giữ để đọc dữ liệu lịch sử.');
  const roomRef = doc(db, 'projects', projectId, 'rooms', request.roomId);
  const quantityRequest = 'measuredQuantity' in request ? request : null;
  const floorRef = quantityRequest ? doc(db, 'projects', projectId, 'floor_plans', quantityRequest.floorId) : null;
  return runWithOptionalPush(db,notificationIntent,()=>getCurrentRealFirebaseUser()?.uid===user.uid,allowedIntent=>runTransaction(db, async (transaction): Promise<RoomProgressItem> => {
    const roomSnap = await transaction.get(roomRef);
    // Reads precede writes in a Firestore transaction, including the floor calibration.
    const floorSnap = floorRef ? await transaction.get(floorRef) : null;
    if (!roomSnap.exists()) throw new Error('Căn/Phòng không còn tồn tại trên máy chủ. Chưa lưu.');
    const current = roomSnap.data() as RoomProgressItem;
    const allowed = 'measuredQuantity' in request
      ? canApplyDirectHighlightQuantity(current, request)
      : canApplyDirectHighlightShapes(current, request);
    if (!allowed) throw new Error('Dữ liệu phòng/hạng mục thay đổi, bị khóa, nghiệm thu hoặc giá trị đo không khớp vùng tổng tự tính. Hãy kiểm tra chế độ/vùng nguồn trong Căn/Phòng; chưa ghi đè.');
    if (quantityRequest) {
      if (!floorSnap?.exists()) throw new Error('Không tìm thấy mặt bằng nguồn đo trên Firestore.');
      const latestFloor = floorSnap.data() as FloorPlan;
      const calibration = latestFloor.highlightMetricCalibration;
      if (latestFloor.id !== quantityRequest.floorId ||
          floorMetricSourceKey(latestFloor) !== quantityRequest.expectedFloorSourceKey ||
          !calibration || calibration.sourceKey !== quantityRequest.expectedFloorSourceKey ||
          calibration.updatedAt !== quantityRequest.expectedCalibrationUpdatedAt ||
          calibration.floorId !== latestFloor.id) {
        throw new Error('Ảnh hoặc hiệu chuẩn mặt bằng đã thay đổi trên thiết bị khác. Cần đo lại; chưa cập nhật khối lượng.');
      }
      if (!verifyDirectHighlightMeasurement(current,latestFloor,quantityRequest)) throw new Error('Kết quả đo không khớp hình học, tỷ lệ hoặc nguồn khối lượng. Chưa lưu.');
    }
    const next = quantityRequest ? withDirectHighlightQuantity(current, quantityRequest) : current;
    const changed = request.shapes ? withDirectHighlightShapes(next, request.category, request.target, request.shapes) : next;
    const updatedAt = Math.max(Date.now(), Number(current.updatedAt || 0) + 1);
    const revision = Math.max(0, Number(current.revision || 0)) + 1;
    const fields: Record<string, unknown> = {
      revision, updatedAt, updatedByUid: user.uid,
      updatedByEmail: normalizeEmail(user.email),
      updatedByDeviceId: getDeviceId(), updatedByDeviceName: getDeviceName(),
    };
    if (request.shapes) {
      if (request.target === 'main') fields.categoryHighlightShapes = changed.categoryHighlightShapes;
      else fields.subItems = changed.subItems;
    }
    if (quantityRequest) {
      if (request.target === 'main') {
        fields.categoryVolumes = changed.categoryVolumes;
        fields.categoryHighlightAutoMode = changed.categoryHighlightAutoMode;
        if (isDirectPrimaryCategory(current,request.category)) fields.workVolume = changed.workVolume;
      }
      else fields.subItems = changed.subItems;
    }
    transaction.update(roomRef, sanitizePayloadForCloud(fields));
    appendAtomicPushReceipts(db,transaction,projectId,'rooms',user.uid,allowedIntent,current,{...current,...fields});
    return { ...changed, ...fields } as RoomProgressItem;
  }, { maxAttempts: 3 }));
}

/** Confirmed accepted quantity correction: the geometry/calibration, quantities
 * and append-only activity receipts commit together or not at all. No payment
 * records, room identities, status, units or unrelated fields are rewritten. */
export async function commitRoomQuantityAdjustment(projectId:string,request:QuantityAdjustmentRequest,notificationIntent?:'USER_UPDATE'):Promise<{rooms:RoomProgressItem[];floor?:FloorPlan}>{
  const user=getCurrentRealFirebaseUser();
  if(!user||!user.email||user.isAnonymous||!projectId||projectId!==request.projectId||
     (typeof navigator!=='undefined'&&!navigator.onLine)||[projectId,request.floorId].some(id=>!id||id.includes('/')))throw Error('Cần ADMIN đã đăng nhập và có mạng.');
  const role=await fetchProjectUserRoleFromCloud(projectId,user);
  if(role.verification!=='verified'||!role.allowed||role.role!=='ADMIN')throw Error('Chỉ ADMIN đã xác minh được điều chỉnh nghiệm thu.');
  const parent=(name:string)=>collection(db,'projects',projectId,name);
  const floorRef=doc(parent('floor_plans'),request.floorId);
  const [roomList,workList]=await Promise.all([
    getDocsFromServer(query(parent('rooms'),where('floorId','==',request.floorId))),
    getDocsFromServer(parent('work_volumes')),
  ]);
  const existingRoomIds=roomList.docs.filter(d=>!d.data().deleted&&!d.data().deletedAt).map(d=>d.id);
  const roomIds=request.kind==='geometry'?request.edits.map(e=>e.roomId):existingRoomIds;
  const catalogIds=workList.docs.filter(d=>!d.data().deleted&&!d.data().deletedAt).map(d=>d.id);
  if(roomIds.length>400||catalogIds.length>1000||roomIds.some(id=>!id||id.includes('/')))throw Error('Phạm vi quá lớn để điều chỉnh đồng thời an toàn.');
  const roomRefs=roomIds.map(id=>doc(parent('rooms'),id));
  const catalogRefs=catalogIds.map(id=>doc(parent('work_volumes'),id));
  const receiptRefs=new Map(roomIds.map(id=>[id,doc(parent('activityLogs'))]));
  return runWithOptionalPush(db,notificationIntent,()=>getCurrentRealFirebaseUser()?.uid===user.uid,allowedIntent=>runTransaction(db,async tx=>{
    const [floorSnap,roomReads,catalogReads]=await Promise.all([tx.get(floorRef),Promise.all(roomRefs.map(r=>tx.get(r))),Promise.all(catalogRefs.map(r=>tx.get(r)))]);
    if(!floorSnap.exists()||floorSnap.data().deleted===true||roomReads.some(r=>!r.exists()||r.data()?.deleted===true)||catalogReads.some(r=>!r.exists()||r.data()?.deleted===true))throw Error('Mặt bằng hoặc danh mục đã thay đổi. Chưa lưu.');
    const floor={...floorSnap.data(),id:floorSnap.id} as FloorPlan;
    if(!floor.imageUrl&&(floor.imageAssetId||floor.storagePath||floor.cloudFileId||floor.driveFileId))floor.imageUrl='durable-image-source'; // Source key uses immutable image identity; do not persist placeholder.
    const rooms=roomReads.map(r=>({...r.data(),id:r.id} as RoomProgressItem));
    const catalog=catalogReads.map(r=>({...r.data(),id:r.id} as WorkVolume));
    const {token,projectId:_projectId,...input}=request;
    const plan=planRoomQuantityAdjustment(input,floor,rooms,catalog);
    assertQuantityAdjustmentApproved(plan,token);
    if(getCurrentRealFirebaseUser()?.uid!==user.uid)throw Error('Tài khoản đã đổi. Chưa lưu.');
    const actor={updatedByUid:user.uid,updatedByEmail:normalizeEmail(user.email),updatedByDeviceId:getDeviceId(),updatedByDeviceName:getDeviceName()};
    const now=Date.now();
    let savedFloor:FloorPlan|undefined;
    if(input.kind==='calibration'){
      const fields={highlightMetricCalibration:input.calibration,revision:Math.max(0,Number(floor.revision||0))+1,updatedAt:Math.max(now,Number(floor.updatedAt||0)+1),...actor};
      tx.update(floorRef,sanitizePayloadForCloud(fields));savedFloor={...floor,...fields};
      if(plan.changedRooms.size<=3)appendAtomicPushReceipts(db,tx,projectId,'floor_plans',user.uid,allowedIntent,floor,{...floor,...fields});
    }
    const savedRooms:RoomProgressItem[]=[];
    for(const [i,room] of rooms.entries()){
      const next=plan.changedRooms.get(room.id);if(!next)continue;
      const fields:Record<string,unknown>={revision:Math.max(0,Number(room.revision||0))+1,updatedAt:Math.max(now,Number(room.updatedAt||0)+1),...actor};
      if(input.kind==='geometry'&&geometryChanged(room,next))Object.assign(fields,{x:next.x,y:next.y,width:next.width,height:next.height,points:next.points||[],isPolyline:!!next.isPolyline});
      if(next.workVolume!==room.workVolume)fields.workVolume=next.workVolume;
      if(next.categoryVolumes!==room.categoryVolumes)fields.categoryVolumes=next.categoryVolumes;
      if(next.quantityFormulaSettings!==room.quantityFormulaSettings)fields.quantityFormulaSettings=next.quantityFormulaSettings;
      if(next.subItems!==room.subItems)fields.subItems=next.subItems;
      tx.update(roomRefs[i],sanitizePayloadForCloud(fields));
      if(input.kind==='geometry'&&plan.changedRooms.size<=3)appendAtomicPushReceipts(db,tx,projectId,'rooms',user.uid,allowedIntent,room,{...room,...fields});
      savedRooms.push({...next,...fields} as RoomProgressItem);
      const rows=plan.changes.filter(c=>c.roomId===room.id);
      const correction=input.acceptedRoomIds.includes(room.id);
      const description=(correction?'Điều chỉnh nghiệm thu':'Cập nhật khối lượng liên kết')+' · '+room.roomName+' · '+(input.kind==='geometry'?'Highlight':'Đo tỷ lệ')+
        (rows.length?' · '+rows.map(c=>c.label+': '+c.before+' → '+c.after+' '+c.unit).join('; '):' · KL giữ nguyên');
      const beforeData={x:room.x,y:room.y,width:room.width,height:room.height,points:room.points||[],isPolyline:!!room.isPolyline,quantities:rows.map(c=>({settingId:c.settingId,label:c.label,unit:c.unit,value:c.before}))};
      const afterData={x:next.x,y:next.y,width:next.width,height:next.height,points:next.points||[],isPolyline:!!next.isPolyline,quantities:rows.map(c=>({settingId:c.settingId,label:c.label,unit:c.unit,value:c.after}))};
      const ref=receiptRefs.get(room.id)!;
      tx.set(ref,sanitizePayloadForCloud({id:ref.id,projectId,userUid:user.uid,userEmail:normalizeEmail(user.email),userName:user.displayName||'',actorRole:'ADMIN',deviceId:getDeviceId(),deviceName:getDeviceName(),...getClientAuditContext(),module:'rooms',action:'UPDATE',recordId:room.id,description,details:description,beforeData,afterData,clientTimestamp:now,timestamp:now,createdAt:now,syncStatus:'SYNCED'}));
    }
    return {rooms:savedRooms,floor:savedFloor};
  },{maxAttempts:3}));
}

/** Explicit category correction for a bounded set of unstarted rooms. Replace
 * only verified top-level maps (Firestore merge would retain old category keys).
 * Historical references are never rewritten. Server-side history scan is a
 * conservative preflight; room/catalog revisions are rechecked transactionally. */
export async function commitRoomMainCategoryChanges(projectId:string,requests:RoomMainCategoryChangeRequest[]):Promise<void>{
  const user=getCurrentRealFirebaseUser();
  if(!projectId||!user||(typeof navigator!=='undefined'&&!navigator.onLine))throw Error('Cần đăng nhập và online để đổi hạng mục.');
  const roomIds=requests.map(r=>r.roomId);
  if(!requests.length||requests.length>20||new Set(roomIds).size!==roomIds.length||
    [projectId,...requests.flatMap(r=>[r.roomId,r.floorId,r.sourceCatalogId,r.targetCatalogId])].some(id=>!id||id.includes('/')))throw Error('Mỗi lần đổi tối đa 20 phòng, ID phải duy nhất và hợp lệ.');
  const role=await fetchProjectUserRoleFromCloud(projectId,user);
  if(role.verification!=='verified'||!role.allowed||role.role!=='ADMIN')throw Error('Chỉ ADMIN đã xác minh được đổi hạng mục.');
  const root=(name:string)=>collection(db,'projects',projectId,name);
  // Query only explicitly room-linked history; include tombstones. Do not
  // infer a room association from ambiguous old floor-level receipts.
  const [catalogSnap,warehouse,defects,checklist]=await Promise.all([
    getDocsFromServer(root('work_volumes')),
    getDocsFromServer(query(root('inventory'),where('sourceRoomId','in',roomIds),limit(1))),
    getDocsFromServer(query(root('defects'),where('roomId','in',roomIds),limit(1))),
    getDocsFromServer(query(root('checklist'),where('roomId','in',roomIds),limit(1))),
  ]);
  if(!warehouse.empty||!defects.empty||!checklist.empty)throw Error('Phòng có lịch sử Kho/Defect/Checklist. Không đổi tự động.');
  const catalog=catalogSnap.docs.map(s=>({...s.data(),id:s.id} as WorkVolume));
  const catalogIds=[...new Set(requests.flatMap(r=>[r.sourceCatalogId,r.targetCatalogId]))];
  const catalogRefs=catalogIds.map(id=>doc(root('work_volumes'),id));
  const roomRefs=roomIds.map(id=>doc(root('rooms'),id));
  await runTransaction(db,async tx=>{
    const catalogReads=await Promise.all(catalogRefs.map(ref=>tx.get(ref)));
    const roomReads=await Promise.all(roomRefs.map(ref=>tx.get(ref)));
    if(catalogReads.some(s=>!s.exists()||s.data()?.deleted===true))throw Error('Danh mục nguồn/đích không còn hoạt động.');
    const latest=catalog.filter(v=>!catalogIds.includes(v.id));
    latest.push(...catalogReads.map(s=>({...s.data(),id:s.id} as WorkVolume)));
    const plans=roomReads.map((snap,i)=>{
      if(!snap.exists()||snap.data()?.deleted===true)throw Error('Phòng không còn tồn tại.');
      const room=snap.data() as RoomProgressItem;
      const plan=validateRoomMainCategoryChange(room,latest,requests[i]);
      return {room,patch:plan.patch};
    });
    plans.forEach(({room,patch},i)=>{
      tx.update(roomRefs[i],sanitizePayloadForCloud({...patch,revision:Number(room.revision)+1,
        updatedAt:Math.max(Date.now(),room.updatedAt+1),updatedByUid:user.uid,updatedByEmail:normalizeEmail(user.email),
        updatedByDeviceId:getDeviceId(),updatedByDeviceName:getDeviceName()}));
    });
  },{maxAttempts:3});
  void Promise.all(requests.map(r=>saveProjectAuditLog(projectId,{module:'rooms',action:'UPDATE',recordId:r.roomId,
    description:'Đổi hạng mục chính: '+r.sourceTitle+' → '+r.targetTitle,actorRole:'ADMIN'}))).catch(err=>console.warn('Room category audit warning',err));
}

/** Explicit, server-acknowledged unlink of a secondary empty category.
 * Never uses merge:true (nested keys would survive). Replace only the two
 * verified maps from the current server record; no other business field changes. */
export async function commitEmptyRoomCategoryDetach(projectId: string, request: EmptyRoomCategoryDetachRequest): Promise<void> {
  const user = getCurrentRealFirebaseUser();
  if (!projectId || !user || (typeof navigator !== 'undefined' && !navigator.onLine)) throw new Error('Cần đăng nhập và online để gỡ liên kết.');
  if (!request.roomId || !request.catalogId || [projectId, request.roomId, request.catalogId].some(id => id.includes('/'))) throw new Error('ID không hợp lệ.');
  const role = await fetchProjectUserRoleFromCloud(projectId, user);
  if (role.verification !== 'verified' || !role.allowed || role.role !== 'ADMIN') throw new Error('Chỉ ADMIN được gỡ liên kết hạng mục.');
  const roomRef = doc(db, 'projects', projectId, 'rooms', request.roomId);
  const catalogRef = doc(db, 'projects', projectId, 'work_volumes', request.catalogId);
  await runTransaction(db, async transaction => {
    const roomSnap = await transaction.get(roomRef);
    const catalogSnap = await transaction.get(catalogRef);
    if (!roomSnap.exists() || !catalogSnap.exists() || roomSnap.data().deleted === true || catalogSnap.data().deleted === true)
      throw new Error('Phòng hoặc hạng mục không còn hoạt động.');
    const current = roomSnap.data() as RoomProgressItem;
    const catalog = { ...catalogSnap.data(), id: catalogSnap.id } as WorkVolume;
    const plan = validateEmptyRoomCategoryDetach(current, [catalog], request);
    const fields = {
      categoryVolumes: plan.categoryVolumes,
      ...(current.categoryVolumeUnits ? { categoryVolumeUnits: plan.categoryVolumeUnits } : {}),
      revision: Number(current.revision) + 1,
      updatedAt: Math.max(Date.now(), current.updatedAt + 1),
      updatedByUid: user.uid, updatedByEmail: normalizeEmail(user.email),
      updatedByDeviceId: getDeviceId(), updatedByDeviceName: getDeviceName(),
    };
    transaction.update(roomRef, sanitizePayloadForCloud(fields));
  }, { maxAttempts: 3 });
}

/** Create a new team and the form's crew record as one acknowledged transaction.
 * Directory name scan is authoritative; deterministic ID serializes two concurrent
 * automatic creates. Manual directory creation remains a separate existing flow. */
export async function commitNewCrewTeamAndLog(projectId:string, team:TeamInfo, record:CrewRecord, original?:CrewRecord, notificationIntent?:'USER_CREATE') {
  const user=getCurrentRealFirebaseUser();
  if (!projectId || !user || (typeof navigator!=='undefined' && !navigator.onLine)) throw new Error('Cần kết nối Firestore để tạo đội mới.');
  const role=await fetchProjectUserRoleFromCloud(projectId,user);
  if(role.verification!=='verified'||!role.allowed||role.role!=='ADMIN') throw new Error('Chỉ ADMIN được tạo đội mới.');
  if(team.id!==crewAutoTeamId(team.name)||record.teamId!==team.id) throw new Error('Liên kết đội mới không hợp lệ.');
  const existing=await getDocsFromServer(collection(db,'projects',projectId,'teams'));
  if(existing.docs.some(s=>{const t=s.data();return !t.deleted&&t.deletedAt==null&&normalizeTeamDirectoryName(t.name)===normalizeTeamDirectoryName(team.name);})) {
    throw new Error('Tên đội đã được tạo trên thiết bị khác. Hãy chờ đồng bộ danh mục và lưu lại; chưa tạo thêm đội.');
  }
  const now=Date.now();
  const metadata={updatedAt:now,updatedByUid:user.uid,updatedByEmail:normalizeEmail(user.email),updatedByDeviceId:getDeviceId(),updatedByDeviceName:getDeviceName(),deleted:false,deletedAt:null,deletedByUid:null,deletedBy:null};
  const teamPayload=sanitizePayloadForCloud({...team,...metadata,revision:1,createdAt:now,createdByUid:user.uid}) as TeamInfo;
  const recordPayload=sanitizeSubcollectionItemForCloud('crew_records',{...record,...metadata,revision:Math.max(0,Number(original?.revision||0))+1,updatedAt:Math.max(now,Number(original?.updatedAt||0)+1),createdAt:original?.createdAt||record.createdAt||now,...(!original?{createdByUid:user.uid}:{})}) as CrewRecord;
  const saved=await commitCrewAutoTeamPair(db,projectId,teamPayload,recordPayload,original,notificationIntent,()=>getCurrentRealFirebaseUser()?.uid===user.uid);
  // Audit is best-effort only after the pair is durably acknowledged; no second data write.
  void Promise.all([saveProjectAuditLog(projectId,{module:'teams',action:'CREATE',recordId:saved.team.id,description:'Tạo đội tự động từ ghi nhận quân số',actorRole:'ADMIN'}),saveProjectAuditLog(projectId,{module:'crew_records',action:original?'UPDATE':'CREATE',recordId:saved.record.id,description:'Lưu quân số và liên kết đội mới',actorRole:'ADMIN'})]).catch(err=>console.warn('Crew auto-team audit warning',err));
  return saved;
}

/**
 * Save / sync a single project to Firebase Cloud using modern subcollections
 */
export async function saveProjectMetadataToCloud(projectId: string, name: string, extra: { contractorName?: string; inspectorName?: string; projectLocation?: string } = {}): Promise<void> {
  if (!projectId || !name.trim()) return;
  const user = getCurrentRealFirebaseUser();
  if (!user || !user.email) throw new Error('Cần đăng nhập Google/Firebase để đồng bộ dự án.');
  const ref = doc(db, 'projects', projectId);
  const snap = await getDoc(ref).catch(() => null);
  const now = Date.now();
  if (!snap || !snap.exists()) {
    await setDoc(ref, {
      id: projectId,
      name: name.trim(),
      ownerUid: user.uid,
      ownerEmail: normalizeEmail(user.email),
      contractorName: extra.contractorName || '',
      inspectorName: extra.inspectorName || '',
      projectLocation: extra.projectLocation || '',
      syncCode: projectId.slice(0, 8).toUpperCase(),
      // New projects are canonical by definition. Existing legacy projects keep
      // their current identity until an ADMIN explicitly merges them.
      canonicalProjectId: projectId,
      schemaVersion: 3,
      dataSchemaVersion: CURRENT_DATA_SCHEMA_VERSION,
      createdAt: serverTimestamp(),
      updatedAt: now,
      updatedByUid: user.uid,
      updatedByEmail: normalizeEmail(user.email),
      updatedByDeviceId: getDeviceId(),
      updatedByDeviceName: getDeviceName(),
    });
    await writeProjectMemberDocs(projectId, { uid: user.uid, email: user.email, role: 'ADMIN', active: true, displayName: user.displayName || '' }).catch(() => {});
    await registerProjectForCurrentUser(projectId, name.trim(), 'ADMIN');
    return;
  }
  if (!snap.data()?.createdAt) {
    await ensureProjectMigrationsInCloud(projectId).catch(() => {});
  }
  await setDoc(ref, {
    name: name.trim(),
    ...(extra.contractorName !== undefined ? { contractorName: extra.contractorName } : {}),
    ...(extra.inspectorName !== undefined ? { inspectorName: extra.inspectorName } : {}),
    ...(extra.projectLocation !== undefined ? { projectLocation: extra.projectLocation } : {}),
    updatedAt: now,
    updatedByUid: user.uid,
    updatedByEmail: normalizeEmail(user.email),
    updatedByDeviceId: getDeviceId(),
    updatedByDeviceName: getDeviceName(),
  }, { merge: true });
  const roleInfo = await fetchProjectUserRoleFromCloud(projectId, user).catch(() => null);
  await registerProjectForCurrentUser(projectId, name.trim(), roleInfo?.allowed ? roleInfo.role : 'VIEWER');
}


/**
 * Archive/unarchive a project without deleting business records or media.
 * Archive is ADMIN-only and changes only lightweight root metadata; Firestore/R2
 * content remains untouched and can be made active again later.
 */
export async function setProjectArchivedState(projectId: string, archived: boolean): Promise<number> {
  if (!projectId) throw new Error('PROJECT_ARCHIVE_ID_REQUIRED');
  await ensureAuth();
  const user = getCurrentRealFirebaseUser();
  if (!user?.uid || !user.email) throw new Error('PROJECT_ARCHIVE_AUTH_REQUIRED');

  const roleInfo = await fetchProjectUserRoleFromCloud(projectId, user);
  if (roleInfo.verification !== 'verified' || !roleInfo.allowed || roleInfo.role !== 'ADMIN') {
    throw new Error('PROJECT_ARCHIVE_ADMIN_REQUIRED');
  }

  const projectRef = doc(db, 'projects', projectId);
  const snap = await getDocFromServer(projectRef);
  if (!snap.exists() || snap.data()?.deleted === true) throw new Error('PROJECT_ARCHIVE_NOT_FOUND');

  const now = Date.now();
  await setDoc(projectRef, {
    archivedAt: archived ? now : null,
    archivedByUid: archived ? user.uid : null,
    archivedByEmail: archived ? normalizeEmail(user.email) : null,
    updatedAt: now,
    updatedByUid: user.uid,
    updatedByEmail: normalizeEmail(user.email),
    updatedByDeviceId: getDeviceId(),
    updatedByDeviceName: getDeviceName(),
  }, { merge: true });

  // Force discovery to re-read the canonical project root on the next index event,
  // then touch the user's own project index so other open tabs/devices refresh promptly.
  discoveryProjectCache.delete(`${user.uid}:${projectId}`);
  await registerProjectForCurrentUser(projectId, String(snap.data()?.name || projectId), roleInfo.role).catch(() => {});
  return archived ? now : 0;
}

export async function saveProjectToCloud(project: { id: string; name: string; syncCode?: string; payload?: any; contractorName?: string; inspectorName?: string; projectLocation?: string; [key: string]: any }, options?: { authoritativeBackupRestore?: boolean; createOnly?: boolean }): Promise<void> {
  try {
    // Full import/restore bypasses the diff writer: fail before project metadata writes.
    assertP21DemoFullProjectSaveBoundary(p21DemoWriterGates);
    await ensureAuth();
    const authoritativeBackupRestore = options?.authoritativeBackupRestore === true;
    const createOnly = options?.createOnly === true;
    if (createOnly && authoritativeBackupRestore) throw new Error('Không thể tạo mới và ghi đè dự án đồng thời.');
    const financialActor = getCurrentRealFirebaseUser();
    if (createOnly && !financialActor) throw new Error('Tạo dự án từ bản sao lưu cần tài khoản Firebase đã xác thực.');
    let authoritativeRestoreActor: User | null = null;
    let canWriteFinancials = false;
    if (financialActor) {
      try {
        const root = await getDocFromServer(doc(db, 'projects', project.id));
        if (!root.exists()) {
          // A fresh project will be created with this signed-in user as owner below.
          canWriteFinancials = true;
        } else {
          const roleInfo = await fetchProjectUserRoleFromCloud(project.id, financialActor);
          canWriteFinancials = roleInfo.verification === 'verified' && roleInfo.allowed && roleInfo.role === 'ADMIN';
        }
      } catch (err) {
        // Financial writes are never guessed from local state. Business writes may still
        // proceed under Rules, but price data stays untouched until ADMIN is verified.
        console.warn('[Financial isolation] ADMIN verification unavailable; financial writes skipped:', err);
      }
    }
    if (authoritativeBackupRestore) {
      const restoreActor = getCurrentRealFirebaseUser();
      if (!restoreActor) throw new Error('Khôi phục bản sao lưu cần tài khoản Firebase đã xác thực.');
      authoritativeRestoreActor = restoreActor;
      const restoreRole = await fetchProjectUserRoleFromCloud(project.id, restoreActor);
      if (restoreRole.verification !== 'verified' || !restoreRole.allowed || restoreRole.role !== 'ADMIN') {
        throw new Error('Chỉ ADMIN đã xác minh mới được khôi phục chính xác dữ liệu từ bản sao lưu.');
      }
      // The authoritative restore role check is also the financial-write authority.
      // Reuse this verified result so a transient earlier preflight cannot silently skip
      // work_volume_financials and then remove the only legacy unitPrice copy.
      canWriteFinancials = true;
    }

    let payloadData = project.payload;
    if (!payloadData) {
      const copy = { ...project };
      delete copy.id;
      delete copy.name;
      delete copy.syncCode;
      delete copy.updatedAt;
      delete copy.updatedBy;
      delete copy.contractorName;
      delete copy.inspectorName;
      delete copy.projectLocation;
      payloadData = copy;
    }

    const syncCode = project.syncCode || project.id.slice(0, 8).toUpperCase();
    
    // Save metadata with ownerUid and ownerEmail immutability
    try {
      const metadataRef = doc(db, 'projects', project.id);
      const currentUser = createOnly ? financialActor : getCurrentAppUser();
      const existingSnap = createOnly ? null : await getDoc(metadataRef).catch(() => null);
      const existingData = existingSnap && existingSnap.exists() ? existingSnap.data() : null;
      const finalOwnerUid = existingData?.ownerUid || (currentUser ? currentUser.uid : null);
      const finalOwnerEmail = existingData?.ownerEmail || normalizeEmail(currentUser?.email);
      if (existingData && !existingData.createdAt) {
        await ensureProjectMigrationsInCloud(project.id).catch(() => {});
      }

      const metadata = {
        id: project.id,
        ...(!existingData ? { createdAt: serverTimestamp(), canonicalProjectId: project.id } : {}),
        name: project.name || 'Dự án',
        syncCode,
        updatedAt: Date.now(),
        schemaVersion: 3, // Legacy storage-format marker; data schema is tracked separately below
        dataSchemaVersion: CURRENT_DATA_SCHEMA_VERSION,
        updatedBy: typeof window !== 'undefined' ? window.navigator.userAgent : 'device',
        contractorName: project.contractorName || '',
        inspectorName: project.inspectorName || '',
        ...(project.projectLocation !== undefined ? { projectLocation: project.projectLocation } : {}),
        ...(finalOwnerUid ? { ownerUid: finalOwnerUid } : {}),
        ...(finalOwnerEmail ? { ownerEmail: finalOwnerEmail } : {}),
      };
      if (createOnly) {
        // Reserve the exact ID atomically. If another writer creates it between the
        // earlier server preflight and this write, Firestore retries the transaction;
        // the retry sees the existing root and never overwrites it or its descendants.
        await runTransaction(db, async tx => {
          if (!financialActor || getCurrentRealFirebaseUser()?.uid !== financialActor.uid) {
            throw new Error('Phiên đăng nhập đã đổi. Không tạo dự án.');
          }
          const root = await tx.get(metadataRef);
          if (root.exists()) throw new Error('ID dự án đã tồn tại trên Cloud. Đóng hộp thoại, làm mới danh sách và chọn lại hành động phục hồi.');
          if (getCurrentRealFirebaseUser()?.uid !== financialActor.uid) {
            throw new Error('Phiên đăng nhập đã đổi. Không tạo dự án.');
          }
          tx.set(metadataRef, metadata);
        });
        canWriteFinancials = true;
      } else {
        await setDoc(metadataRef, metadata, { merge: true });
      }
      if (currentUser && !currentUser.isAnonymous) {
        const roleInfo = await fetchProjectUserRoleFromCloud(project.id, currentUser).catch(() => null);
        const safeRole = roleInfo?.allowed ? roleInfo.role : (finalOwnerUid === currentUser.uid ? 'ADMIN' : 'VIEWER');
        await registerProjectForCurrentUser(project.id, project.name || project.id, safeRole);
      }
    } catch (metaErr) {
      // Existing normal UPSERT may skip metadata under editor permissions. A
      // create-only restore must never proceed to business writes after a failed
      // ID reservation (including collision, unavailable server or denied read).
      if (createOnly) throw metaErr;
      console.warn('[Cloud Sync] Project metadata update skipped or disallowed for current role:', metaErr);
    }

    // Extract subcollections and write them
    const subNames = REALTIME_COLLECTIONS;

    let batch = writeBatch(db);
    let operationCount = 0;
    const now = Date.now();
    const commitBatch = async (context: string) => {
      if (operationCount <= 0) return;
      try {
        await batch.commit();
      } catch (err: any) {
        const wrapped = new Error(`Firestore restore failed at ${context}: ${String(err?.code || err?.message || err)}`);
        (wrapped as any).code = err?.code || 'restore-write-failed';
        throw wrapped;
      }
      batch = writeBatch(db);
      operationCount = 0;
    };
    const commitWorkVolumeRestoreFinancial = async (itemId: string, financial: Record<string, any>) => {
      const financialBatch = writeBatch(db);
      financialBatch.set(
        doc(db, 'projects', project.id, WORK_VOLUME_FINANCIAL_COLLECTION, itemId),
        financial,
        { merge: true },
      );
      try {
        await financialBatch.commit();
      } catch (err: any) {
        const wrapped = new Error(`Firestore restore failed at ${WORK_VOLUME_FINANCIAL_COLLECTION}/${itemId}: ${String(err?.code || err?.message || err)}`);
        (wrapped as any).code = err?.code || 'restore-financial-write-failed';
        throw wrapped;
      }
    };

    // Read independent business collections in parallel before writing. This removes
    // one network round-trip per collection from manual JSON restore and is safer for an
    // authoritative restore: if a required collection cannot be read, fail before any
    // business subcollection writes begin instead of discovering it halfway through.
    const existingCloudByCollection = new Map<string, Map<string, any>>();
    const preflightReads = await Promise.all(subNames.map(async ({ cloudName }) => {
      try {
        const existingSnap = await getDocs(collection(db, 'projects', project.id, cloudName));
        return { cloudName, existingSnap, error: null as any };
      } catch (error: any) {
        return { cloudName, existingSnap: null as any, error };
      }
    }));
    for (const { cloudName, existingSnap, error } of preflightReads) {
      const cloudById = new Map<string, any>();
      if (existingSnap) existingSnap.docs.forEach((row: any) => cloudById.set(row.id, row.data()));
      existingCloudByCollection.set(cloudName, cloudById);
      if (!error) continue;
      console.warn(`[Cloud Sync] Could not read current ${cloudName} revisions before full UPSERT:`, error);
      if (authoritativeBackupRestore) {
        const wrapped = new Error(`Firestore restore failed reading current ${cloudName}: ${String(error?.code || error?.message || error)}`);
        (wrapped as any).code = error?.code || 'restore-read-failed';
        throw wrapped;
      }
    }

    // Validate and atomically restore the warehouse before any other business collection
    // is written. JSON contains the ledger, not a trusted derived balance.
    if (authoritativeBackupRestore && !Array.isArray(payloadData.inventory)) {
      throw new Error('WAREHOUSE_JSON_RESTORE_BLOCKED: Bản sao lưu thiếu danh sách phiếu kho.');
    }
    let restoredCatalogWithWarehouse = false;
    if (Array.isArray(payloadData.inventory)) {
      const actor = authoritativeRestoreActor || financialActor;
      if (!actor && (payloadData.inventory.length > 0 || authoritativeBackupRestore)) {
        throw new Error('WAREHOUSE_JSON_RESTORE_BLOCKED: Cần phiên Firebase xác thực.');
      }
      if (actor) {
        await restoreWarehouseJsonAtomic({
        db, projectId: project.id, actorUid: actor.uid, actorEmail: normalizeEmail(actor.email),
        authoritative: authoritativeBackupRestore, incoming: payloadData.inventory,
        incomingNorms: Array.isArray(payloadData.materialNorms) ? payloadData.materialNorms : undefined,
        sanitize: (item) => sanitizeSubcollectionItemForCloud('inventory', item),
        sanitizeNorm: (item) => sanitizeSubcollectionItemForCloud('material_norms', item),
        deviceId: getDeviceId(), deviceName: getDeviceName(),
        });
        restoredCatalogWithWarehouse = Array.isArray(payloadData.materialNorms);
      }
    }

    for (const { cloudName, stateKey } of subNames) {
      if (cloudName === 'inventory' || (cloudName === 'material_norms' && restoredCatalogWithWarehouse)) continue; // already committed with derived balances
      const list = payloadData[stateKey];
      const cloudById = existingCloudByCollection.get(cloudName) || new Map<string, any>();
      const expectedActiveIds = new Set<string>(
        (Array.isArray(list) ? list : [])
          .map((item: any) => String(item?.id || ''))
          .filter(Boolean)
      );

      // Firebase-only rule: a missing item in a local snapshot is NOT proof of deletion.
      // A device may have an incomplete/offline cache. Deletions travel only as explicit
      // tombstones via saveProjectDiffsToCloud(), so a partial local cache can never wipe
      // valid Cloud records during a full/manual save.

      // Upload active local records (UPSERT-only)
      if (Array.isArray(list)) {
        for (const item of list) {
          if (!item || !item.id) continue;
          const docRef = doc(db, 'projects', project.id, cloudName, item.id);
          const sanitized = sanitizeSubcollectionItemForCloud(cloudName, item);
          const currentCloud = cloudById.get(String(item.id));
          const localUpdatedAt = Number(item.updatedAt || 0);
          const cloudUpdatedAt = Number(currentCloud?.updatedAt || 0);
          // A full/import snapshot is never allowed to overwrite a newer Cloud record.
          // Missing/legacy timestamps are accepted only when the Cloud record is also legacy.
          if (!authoritativeBackupRestore && currentCloud && cloudUpdatedAt > 0 && localUpdatedAt <= cloudUpdatedAt) continue;
          // An explicit ADMIN backup restore is the one path allowed to resurrect an
          // item that was deleted after the backup. Only IDs present in the backup are
          // restored; unrelated Cloud tombstones remain untouched.
          const restoredUpdatedAt = authoritativeBackupRestore
            ? Math.max(now, cloudUpdatedAt + 1, localUpdatedAt)
            : Number(item.updatedAt || now);
          // Keep ADMIN-only price writes out of the work_volumes business batch.
          // Otherwise a denial in work_volume_financials is incorrectly reported as
          // "work_volumes", hiding whether lifecycle data or financial RBAC actually failed.
          const hasLegacyUnitPrice = cloudName === 'work_volumes'
            && currentCloud != null
            && Object.prototype.hasOwnProperty.call(currentCloud, 'unitPrice');
          const hasBackupUnitPrice = item.unitPrice !== undefined && item.unitPrice !== null;
          let pendingFinancial: Record<string, any> | null = null;
          if (cloudName === 'work_volumes' && canWriteFinancials) {
            // Old PROD documents may still carry unitPrice inside work_volumes even though
            // schema v6 moved it to work_volume_financials. A v4 backup normally contains
            // the ADMIN price; older backups fall back to the legacy Cloud value so cleanup
            // can never destroy the only remaining price copy.
            const financialSource = authoritativeBackupRestore && hasLegacyUnitPrice && !hasBackupUnitPrice
              ? { ...item, unitPrice: normalizeUnitPrice(currentCloud.unitPrice) }
              : item;
            const financial = financialRecordFromWorkVolume(financialSource);
            if (financial) {
              pendingFinancial = {
                ...financial,
                updatedAt: restoredUpdatedAt,
                updatedByUid: financialActor?.uid || '',
                updatedByEmail: normalizeEmail(financialActor?.email),
              };
            }
          }
          const nextRevision = Math.max(Number(item.revision || 0), Number(currentCloud?.revision || 0) + 1, 1);

          // Rules intentionally reject unitPrice inside work_volumes. With merge:true,
          // merely omitting unitPrice does not remove a legacy PROD field, so request.resource
          // still contains it and the restore is denied. Preserve the price first, then remove
          // only that legacy field from the business document.
          if (authoritativeBackupRestore && cloudName === 'work_volumes' && hasLegacyUnitPrice) {
            if (!pendingFinancial) {
              const wrapped = new Error(`Firestore restore cannot preserve legacy work volume price at ${WORK_VOLUME_FINANCIAL_COLLECTION}/${String(item.id)}`);
              (wrapped as any).code = 'restore-financial-preserve-required';
              throw wrapped;
            }
            await commitWorkVolumeRestoreFinancial(String(item.id), pendingFinancial);
          }
          const removeLegacyWorkVolumeUnitPrice =
            authoritativeBackupRestore && cloudName === 'work_volumes' && hasLegacyUnitPrice;

          const authoritativeDefectArchiveCleanup =
            authoritativeBackupRestore && cloudName === 'defects' && !item?.archivedAt
              ? {
                  // Full Replace must restore the backup's active lifecycle exactly.
                  // merge:true would otherwise preserve historical archive markers from
                  // the destination Cloud document and the UI would hide the restored
                  // Defect even though its ID/server verification succeeded.
                  archivedAt: deleteField(),
                  archivedFloorId: deleteField(),
                  archivedFloorName: deleteField(),
                }
              : {};

          const businessPayload = {
            ...sanitized,
            ...authoritativeDefectArchiveCleanup,
            ...(removeLegacyWorkVolumeUnitPrice ? { unitPrice: deleteField() } : {}),
            deleted: false,
            deletedAt: null,
            deletedByUid: null,
            deletedBy: null,
            revision: nextRevision,
            updatedAt: restoredUpdatedAt
          };
          batch.set(docRef, businessPayload, businessRecordMergeOptions(cloudName, businessPayload));
          operationCount++;

          // Keep per-record diagnostics for authoritative work-volume restore. Legacy
          // prices are committed first (data-loss guard); clean/new records keep the
          // previous business-first ordering to avoid orphan financial rows.
          if (authoritativeBackupRestore && cloudName === 'work_volumes') {
            await commitBatch(`work_volumes/${String(item.id)}`);
            if (pendingFinancial && !hasLegacyUnitPrice) {
              await commitWorkVolumeRestoreFinancial(String(item.id), pendingFinancial);
            }
          }

          // Full backup restores may contain many medium/large business records.
          // Keep batches deliberately below Firestore's request-size ceiling; the 500-write
          // count limit alone is not sufficient when restoring real project snapshots.
          if (operationCount >= 100) {
            await commitBatch(`${cloudName} chunk`);
          }
        }
      }
      if (authoritativeBackupRestore) {
        // "Khôi phục từ bản sao lưu" is a real Full Replace. Rows that are active in
        // Firestore but absent from the backup must be soft-deleted, not left behind to
        // reappear on another device. Use the same monotonic lifecycle fields as normal
        // deletes so Rules/realtime keep one deterministic history.
        const actor = authoritativeRestoreActor || financialActor;
        for (const [cloudId, currentCloud] of cloudById.entries()) {
          if (expectedActiveIds.has(String(cloudId)) || currentCloud?.deleted === true) continue;

          const deletedAt = Math.max(now, Number(currentCloud?.updatedAt || 0) + 1);
          const deletionRevision = Math.max(Number(currentCloud?.revision || 0) + 1, 1);

          if (cloudName === 'work_volumes' && canWriteFinancials) {
            batch.set(doc(db, 'projects', project.id, WORK_VOLUME_FINANCIAL_COLLECTION, String(cloudId)), {
              id: String(cloudId),
              deleted: true,
              updatedAt: deletedAt,
              updatedByUid: actor?.uid || '',
              updatedByEmail: normalizeEmail(actor?.email),
            }, { merge: true });
            operationCount++;
            if (operationCount >= 100) {
              await commitBatch(`${cloudName} financial replace chunk`);
            }
          }

          batch.set(doc(db, 'projects', project.id, cloudName, String(cloudId)), {
            id: String(cloudId),
            deleted: true,
            deletedAt,
            deletedByUid: actor?.uid || '',
            deletedBy: actor?.uid || '',
            revision: deletionRevision,
            updatedAt: deletedAt,
            updatedByUid: actor?.uid || '',
            updatedByEmail: normalizeEmail(actor?.email),
            updatedByDeviceId: getDeviceId(),
            updatedByDeviceName: getDeviceName(),
          }, { merge: true });
          operationCount++;

          if (operationCount >= 100) {
            await commitBatch(`${cloudName} replace chunk`);
          }
        }
      }

      // During explicit backup restore, isolate commits per collection so a Rules/RBAC
      // rejection identifies the exact business collection without weakening any rule.
      if (authoritativeBackupRestore) {
        await commitBatch(cloudName);
      }
    }

    if (operationCount > 0) {
      await commitBatch('final batch');
    }
  } catch (err: any) {
    const code = String(err?.code || '').trim();
    const message = String(err?.message || err || '').trim();
    console.error("Firestore Write Error:", { code, message, cause: err });
    const detail = [code, message].filter(Boolean).filter((value, index, all) => all.indexOf(value) === index).join(': ');
    throw new Error(detail
      ? `Lỗi lưu dự án lên đám mây (${detail}).`
      : 'Lỗi lưu dự án lên đám mây. Vui lòng kiểm tra kết nối và thử lại.');
  }
}

/**
 * Save only incremental changesets (diffs) to Firestore subcollections
 * Decouples project root metadata write from subcollection writes for EDITOR role support
 */
function auditSafeValue(value: any): any {
  if (typeof value === 'string') {
    if (value.startsWith('data:image/') || value.length > 2000) return `[VALUE_OMITTED:${value.length}]`;
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > 30) return `[ARRAY:${value.length}]`;
    return value.map(auditSafeValue);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value).slice(0, 30)) {
      if (/base64|dataUrl|localUri|blob/i.test(k)) continue;
      out[k] = auditSafeValue(v);
    }
    return out;
  }
  return value;
}

function buildAuditChangedFields(before: any, after: any): Record<string, { before: any; after: any }> {
  const result: Record<string, { before: any; after: any }> = {};
  const skip = new Set(['updatedAt','updatedByUid','updatedByEmail','updatedByDeviceId','updatedByDeviceName','deletedAt']);
  const keys = new Set<string>([...Object.keys(before || {}), ...Object.keys(after || {})]);
  for (const key of keys) {
    if (skip.has(key) || /base64|dataUrl|localUri|blob/i.test(key)) continue;
    const b = before?.[key];
    const a = after?.[key];
    let same = false;
    try { same = JSON.stringify(b) === JSON.stringify(a); } catch (_) { same = b === a; }
    if (!same) result[key] = { before: auditSafeValue(b), after: auditSafeValue(a) };
    if (Object.keys(result).length >= 40) break;
  }
  return result;
}


/**
 * Queue business mutations into Firestore's official persistent write queue while the
 * browser is offline. This function deliberately performs no server reads and does not
 * await acknowledgement: writeBatch.commit() immediately enters the SDK mutation queue
 * and its Promise settles only after reconnect/server validation.
 *
 * This is NOT a second database/outbox. Firestore persistence owns the pending writes.
 * Rules still validate role/revision when connectivity returns; stale writes are rejected
 * and the realtime/cache listener reconciles the authoritative server state.
 */
export function queueProjectDiffsToFirestoreOffline(
  projectId: string,
  projectName: string,
  contractorName: string,
  inspectorName: string,
  projectLocation: string,
  diffs: {
    addedOrModified: { [subcollection: string]: any[] };
    deletedIds: { [subcollection: string]: Array<string | { id: string; deletedAt?: number; revision?: number }> };
  },
  options: { touchProjectMetadata?: boolean; allowFinancialWrites?: boolean; pushIntentScope?:PushIntentScope } = {},
): { queuedRecords: number; commitPromises: Promise<void>[] } {
  if (!projectId) return { queuedRecords: 0, commitPromises: [] };
  // Fail before enqueueing ANY batch (including unrelated collections).
  assertP21DemoWriterBoundary(diffs, p21DemoWriterGates);
  const currentUser = getCurrentAppUser();
  let batch = writeBatch(db);
  let operationCount = 0;
  let queuedRecords = 0;
  const commitPromises: Promise<void>[] = [];

  const flush = () => {
    if (operationCount <= 0) return;
    const pending = batch.commit();
    // Keep the rejection observable in the current session without blocking offline UI.
    pending.catch((err) => console.warn('[Firestore offline queue] server rejected pending batch after reconnect:', err));
    commitPromises.push(pending);
    batch = writeBatch(db);
    operationCount = 0;
  };

  if (options.touchProjectMetadata) {
    batch.set(doc(db, 'projects', projectId), {
      id: projectId,
      name: projectName,
      contractorName,
      inspectorName,
      projectLocation,
      updatedAt: Date.now(),
      dataSchemaVersion: CURRENT_DATA_SCHEMA_VERSION,
      updatedByUid: currentUser?.uid || '',
      updatedByEmail: normalizeEmail(currentUser?.email),
      updatedByDeviceId: getDeviceId(),
      updatedByDeviceName: getDeviceName(),
    }, { merge: true });
    operationCount++;
  }

  for (const [subName, items] of Object.entries(diffs.addedOrModified || {})) {
    for (const item of items || []) {
      if (!item?.id) continue;
      const docRef = doc(db, 'projects', projectId, subName, String(item.id));
      const sanitized = sanitizeSubcollectionItemForCloud(subName, item);
      if (subName === 'work_volumes' && options.allowFinancialWrites === true) {
        const financial = financialRecordFromWorkVolume(item);
        if (financial) {
          batch.set(doc(db, 'projects', projectId, WORK_VOLUME_FINANCIAL_COLLECTION, String(item.id)), {
            ...financial,
            updatedByUid: currentUser?.uid || '',
            updatedByEmail: normalizeEmail(currentUser?.email),
          }, { merge: true });
          operationCount++;
          queuedRecords++;
          if (operationCount >= 400) flush();
        }
      }
      const businessPayload = {
        ...sanitized,
        id: String(item.id),
        deleted: false,
        deletedAt: null,
        deletedByUid: null,
        deletedBy: null,
        revision: Math.max(Number(item.revision || 0), 1),
        updatedAt: Number(item.updatedAt || Date.now()),
        updatedByUid: currentUser?.uid || '',
        updatedByEmail: normalizeEmail(currentUser?.email),
        updatedByDeviceId: getDeviceId(),
        updatedByDeviceName: getDeviceName(),
      };
      // Offline receipt use is separately gated OFF until reconnect/error recovery is certified.
      // An explicit new row can be proven without trusting a cached before-state.
      const actor=getCurrentRealFirebaseUser();
      const offlineIntent=actor&&lookupPushIntent(options.pushIntentScope,projectId,actor.uid,subName,String(item.id),businessPayload.revision);
      const offlineCreate=Boolean(actor&&businessPayload.updatedByUid===actor.uid&&offlineIntent==='USER_CREATE'&&businessPayload.revision===1&&isOfflineCreatePushOutboxEnabled(db));
      if(offlineCreate)flush();
      batch.set(docRef, businessPayload, businessRecordMergeOptions(subName, businessPayload));
      operationCount++;
      queuedRecords++;
      if(offlineCreate&&actor){
        operationCount+=appendAtomicPushReceipts(db,batch,projectId,subName,actor.uid,'USER_CREATE',null,businessPayload);
        flush(); // do not combine extra Rules reads with other business rows.
      }else if (operationCount >= 400) flush();
    }
  }

  for (const [subName, ids] of Object.entries(diffs.deletedIds || {})) {
    for (const deleteEntry of ids || []) {
      const id = typeof deleteEntry === 'string' ? deleteEntry : String(deleteEntry?.id || '');
      if (!id) continue;
      const deletedAt = typeof deleteEntry === 'string' ? Date.now() : Number(deleteEntry.deletedAt || Date.now());
      const revision = typeof deleteEntry === 'string' ? 1 : Math.max(Number(deleteEntry.revision || 0), 1);
      if (subName === 'work_volumes' && options.allowFinancialWrites === true) {
        batch.set(doc(db, 'projects', projectId, WORK_VOLUME_FINANCIAL_COLLECTION, id), {
          id, deleted: true, updatedAt: deletedAt,
          updatedByUid: currentUser?.uid || '', updatedByEmail: normalizeEmail(currentUser?.email),
        }, { merge: true });
        operationCount++;
        queuedRecords++;
        if (operationCount >= 400) flush();
      }
      batch.set(doc(db, 'projects', projectId, subName, id), {
        id,
        deleted: true,
        deletedAt,
        deletedByUid: currentUser?.uid || '',
        deletedBy: currentUser?.uid || '',
        revision,
        updatedAt: deletedAt,
        updatedByUid: currentUser?.uid || '',
        updatedByEmail: normalizeEmail(currentUser?.email),
        updatedByDeviceId: getDeviceId(),
        updatedByDeviceName: getDeviceName(),
      }, { merge: true });
      operationCount++;
      queuedRecords++;
      if (operationCount >= 400) flush();
    }
  }

  flush();
  return { queuedRecords, commitPromises };
}

export async function saveProjectDiffsToCloud(
  projectId: string,
  projectName: string,
  contractorName: string,
  inspectorName: string,
  projectLocation: string,
  diffs: {
    addedOrModified: { [subcollection: string]: any[] };
    deletedIds: { [subcollection: string]: Array<string | { id: string; deletedAt?: number; revision?: number }> };
  },
  options: { touchProjectMetadata?: boolean; allowRootMetadataWrite?: boolean; allowFinancialWrites?: boolean; rootTouchIntervalMs?: number; auditDetailLimit?: number; pushIntentScope?:PushIntentScope } = {}
): Promise<void> {
  try {
    // Fail before root-metadata writes or the first partial 400-record commit.
    assertP21DemoWriterBoundary(diffs, p21DemoWriterGates);
    await ensureAuth();

    const totalChangedRecords =
      Object.values(diffs.addedOrModified).reduce((sum, items) => sum + (Array.isArray(items) ? items.length : 0), 0) +
      Object.values(diffs.deletedIds).reduce((sum, ids) => sum + (Array.isArray(ids) ? ids.length : 0), 0);
    const nowForRoot = Date.now();
    const rootTouchIntervalMs = Math.max(30000, Number(options.rootTouchIntervalMs || 60000));
    const lastRootTouch = projectRootMetadataTouchAt.get(projectId) || 0;
    const shouldTouchRoot = options.allowRootMetadataWrite !== false && (
      options.touchProjectMetadata === true ||
      (totalChangedRecords > 0 && nowForRoot - lastRootTouch >= rootTouchIntervalMs)
    );

    // 1. Root project metadata is NOT touched on every autosave.
    if (shouldTouchRoot) try {
      const metadataRef = doc(db, 'projects', projectId);
      const currentUser = getCurrentAppUser();
      // IMPORTANT: normal autosync never rewrites ownerUid/ownerEmail or grants ADMIN.
      // Ownership is assigned only when a project is created/claimed and membership is managed separately.
      const metaPayload: Record<string, any> = {
        id: projectId,
        name: projectName,
        contractorName,
        inspectorName,
        projectLocation,
        updatedAt: Date.now(),
        schemaVersion: 3,
        dataSchemaVersion: CURRENT_DATA_SCHEMA_VERSION,
        syncCode: projectId.slice(0, 8).toUpperCase(),
        updatedByUid: currentUser?.uid || '',
        updatedByEmail: normalizeEmail(currentUser?.email),
        updatedByDeviceId: getDeviceId(),
        updatedByDeviceName: getDeviceName()
      };
      await setDoc(metadataRef, metaPayload, { merge: true });
      projectRootMetadataTouchAt.set(projectId, nowForRoot);
      console.debug('[cloud save] root metadata touched', projectId, 'changes=', totalChangedRecords);
    } catch (metaErr) {
      // Engineer role may not have permissions on root /projects/{projectId} document - this is expected
      console.warn('[Cloud Sync] Project metadata update skipped or disallowed for current role:', metaErr);
    }

    let batch = writeBatch(db);
    let operationCount = 0;
    const AUDIT_DETAIL_LIMIT = Math.max(0, Math.min(30, Number(options.auditDetailLimit ?? 20)));
    let auditCandidateCount = 0;
    const auditEntries: Array<{ module: string; action: string; recordId: string; description: string; changedFields?: Record<string, { before: any; after: any }>; beforeData?: any; afterData?: any }> = [];

    // 2. Process added / modified items in subcollections
    for (const [subName, items] of Object.entries(diffs.addedOrModified)) {
      for (const item of items) {
        if (!item.id) continue;
        auditCandidateCount++;
        const docRef = doc(db, 'projects', projectId, subName, item.id);
        const sanitized = sanitizeSubcollectionItemForCloud(subName, item);
        if (subName === 'work_volumes' && options.allowFinancialWrites === true) {
          const financial = financialRecordFromWorkVolume(item);
          if (financial) {
            batch.set(doc(db, 'projects', projectId, WORK_VOLUME_FINANCIAL_COLLECTION, String(item.id)), {
              ...financial,
              updatedByUid: getCurrentAppUser()?.uid || '',
              updatedByEmail: normalizeEmail(getCurrentAppUser()?.email),
            }, { merge: true });
            operationCount++;
          }
        }
        const beforeSnap = auditEntries.length < AUDIT_DETAIL_LIMIT ? await getDoc(docRef).catch(() => null) : null;
        const beforeData = beforeSnap && beforeSnap.exists() ? beforeSnap.data() : null;
        const changedFields = buildAuditChangedFields(beforeData || {}, sanitized);
        if (Object.keys(changedFields).length > 0 && auditEntries.length < AUDIT_DETAIL_LIMIT) {
          auditEntries.push({
            module: subName,
            action: beforeData ? 'UPDATE' : 'CREATE',
            recordId: item.id,
            description: `${beforeData ? 'Cập nhật' : 'Tạo'} ${subName} · ${item.id}`,
            changedFields,
            ...(beforeData ? { beforeData: auditSafeValue(beforeData) } : {}),
            afterData: auditSafeValue(sanitized),
          });
        }
        
        const currentUser = getCurrentAppUser();
        if (subName === 'inventory' && sanitized.sourceType === 'room-auto') {
          const browserOnline = typeof navigator === 'undefined' || navigator.onLine;
          if (browserOnline) {
            if (operationCount > 0) {
              await batch.commit();
              batch = writeBatch(db);
              operationCount = 0;
            }
            await runTransaction(db, async (transaction) => {
              const snap = await transaction.get(docRef);
              const current = snap.exists() ? snap.data() : {};
              const quantity = Math.max(Number(current?.quantity || 0), Number(sanitized.quantity || 0));
              transaction.set(docRef, {
                ...sanitized,
                quantity,
                deleted: false,
                deletedAt: null,
                deletedByUid: null,
          deletedBy: null,
                revision: Math.max(Number(current?.revision || 0) + 1, Number(item.revision || 0), 1),
                updatedAt: Math.max(Number(current?.updatedAt || 0) + 1, Number(item.updatedAt || Date.now())),
                updatedByUid: currentUser?.uid || '',
                updatedByEmail: normalizeEmail(currentUser?.email),
                updatedByDeviceId: getDeviceId(),
                updatedByDeviceName: getDeviceName(),
              }, { merge: true });
            });
            continue;
          }
          // Firestore transactions require a server connection. While offline, queue
          // the deterministic ledger row through the official persistent write queue;
          // Rules/revision guards reconcile it on reconnect instead of losing the edit.
        }

        const incomingRevision = Math.max(Number(item.revision || 0), 1);
        const businessPayload = {
          ...sanitized,
          deleted: false,
          deletedAt: null,
          deletedByUid: null,
          deletedBy: null,
          revision: incomingRevision,
          ...(!beforeData && currentUser?.uid ? { createdByUid: currentUser.uid } : {}),
          updatedAt: Number(item.updatedAt || Date.now()),
          updatedByUid: currentUser?.uid || '',
          updatedByEmail: normalizeEmail(currentUser?.email),
          updatedByDeviceId: getDeviceId(),
          updatedByDeviceName: getDeviceName()
        };
        const pushActor=getCurrentRealFirebaseUser();
        const pushIntent=pushActor&&lookupPushIntent(options.pushIntentScope,projectId,pushActor.uid,subName,String(item.id),incomingRevision);
        if(pushActor&&pushIntent&&businessPayload.updatedByUid===pushActor.uid&&isAtomicPushOutboxEnabled(db)){
          // Existing normal writer is unchanged when the DEV feature flag is off.
          // For an explicit user edit, read exact before-state inside the same transaction.
          if(operationCount>0){await batch.commit();batch=writeBatch(db);operationCount=0;}
          try{
            await runTransaction(db,async tx=>{
              if(getCurrentRealFirebaseUser()?.uid!==pushActor.uid)throw Error('PUSH_ACTOR_CHANGED_BEFORE_COMMIT');
              const snapshot=await tx.get(docRef);
              const prior=snapshot.exists()?snapshot.data():null;
              const projected=projectAfterMerge(prior,businessPayload,subName==='rooms'?roomCategoryMergePaths(businessPayload):undefined);
              tx.set(docRef,businessPayload,businessRecordMergeOptions(subName,businessPayload));
              appendAtomicPushReceipts(db,tx,projectId,subName,pushActor.uid,pushIntent,prior,projected);
            },{maxAttempts:3});
            continue;
          }catch(err){
            // An explicit Rules denial means the entire atomic attempt was rejected.
            // Preserve the original business-only Rules path; never retry an ambiguous
            // network/commit outcome or attempt to bypass the business permission check.
            if(String((err as {code?:string})?.code||'')!=='permission-denied'||getCurrentRealFirebaseUser()?.uid!==pushActor.uid)throw err;
            console.warn('[DEV push] Atomic receipt denied; trying unchanged business-only path.');
          }
        }
        batch.set(docRef, businessPayload, businessRecordMergeOptions(subName, businessPayload));
        operationCount++;

        if (operationCount >= 400) {
          await batch.commit();
          batch = writeBatch(db);
          operationCount = 0;
        }
      }
    }

    // 3. Process deleted items as soft-delete tombstones so other devices learn about deletions
    for (const [subName, ids] of Object.entries(diffs.deletedIds)) {
      for (const deleteEntry of ids) {
        const id = typeof deleteEntry === 'string' ? deleteEntry : String(deleteEntry?.id || '');
        if (!id) continue;
        auditCandidateCount++;
        const docRef = doc(db, 'projects', projectId, subName, id);
        const beforeSnap = auditEntries.length < AUDIT_DETAIL_LIMIT ? await getDoc(docRef).catch(() => null) : null;
        const beforeData = beforeSnap && beforeSnap.exists() ? beforeSnap.data() : null;
        const requestedDeletedAt = typeof deleteEntry === 'string' ? Date.now() : Number(deleteEntry.deletedAt || Date.now());
        const requestedRevision = typeof deleteEntry === 'string' ? 0 : Number(deleteEntry.revision || 0);
        const tombstoneRevision = Math.max(requestedRevision, 1);
        if (auditEntries.length < AUDIT_DETAIL_LIMIT) {
          auditEntries.push({ module: subName, action: 'DELETE', recordId: id, description: `Xóa ${subName} · ${id}`, beforeData: auditSafeValue(beforeData || { id }) });
        }
        const currentUser = getCurrentAppUser();
        // Preserve the actual user delete time across offline/reconnect. A stale offline
        // deletion must not become artificially newest merely because connectivity returned.
        if (subName === 'work_volumes' && options.allowFinancialWrites === true) {
          batch.set(doc(db, 'projects', projectId, WORK_VOLUME_FINANCIAL_COLLECTION, id), {
            id, deleted: true, updatedAt: requestedDeletedAt,
            updatedByUid: currentUser?.uid || '', updatedByEmail: normalizeEmail(currentUser?.email),
          }, { merge: true });
          operationCount++;
        }
        batch.set(docRef, {
          id,
          deleted: true,
          deletedAt: requestedDeletedAt,
          deletedByUid: currentUser?.uid || '',
          deletedBy: currentUser?.uid || '',
          revision: tombstoneRevision,
          updatedAt: requestedDeletedAt,
          updatedByUid: currentUser?.uid || '',
          updatedByEmail: normalizeEmail(currentUser?.email),
          updatedByDeviceId: getDeviceId(),
          updatedByDeviceName: getDeviceName()
        }, { merge: true });
        operationCount++;

        if (operationCount >= 400) {
          await batch.commit();
          batch = writeBatch(db);
          operationCount = 0;
        }
      }
    }

    if (operationCount > 0) {
      await batch.commit();
    }

    if (auditCandidateCount > auditEntries.length) {
      auditEntries.push({
        module: 'autosave',
        action: 'BATCH_UPDATE',
        recordId: projectId,
        description: `Đồng bộ nền ${auditCandidateCount} thay đổi (${auditEntries.length} mục ghi chi tiết)`,
      });
    }
    if (auditEntries.length > 0) {
      const auditUser = getCurrentRealFirebaseUser();
      const roleInfo = auditUser
        ? await fetchProjectUserRoleFromCloud(projectId, auditUser).catch(() => null)
        : null;
      const actorRole = roleInfo?.role || 'VIEWER';
      console.debug('[cloud save]', projectId, 'changes=', totalChangedRecords, 'audit=', auditEntries.length);
      await Promise.all(auditEntries.map((entry) => saveProjectAuditLog(projectId, {
        module: entry.module,
        action: entry.action,
        recordId: entry.recordId,
        description: entry.description,
        details: entry.description,
        changedFields: entry.changedFields,
        beforeData: entry.beforeData,
        afterData: entry.afterData,
        actorRole,
      }).catch((err) => console.warn('Activity log write warning:', err))));
    }
  } catch (err) {
    console.error("Firestore Save Diffs Error:", err);
    throw err;
  }
}

export interface ProjectCrewReportData {
  projectId: string;
  projectName: string;
  projectLocation?: string;
  contractorName?: string;
  records: any[];
  teams: any[];
  floorPlans: any[];
  structureConfig?: ProjectStructureConfig;
  updatedAt: number;
}

/**
 * Read the lightweight collections needed by the multi-project manpower report.
 * Floor/Khu-Khối metadata is included so one team working in different structures
 * never gets silently merged into one column on Home/share reports.
 * Defect/photos/work volumes are still intentionally not hydrated here.
 */
export async function fetchProjectCrewReportData(
  projectId: string,
  startDate: string,
  endDate: string,
  options: { serverOnly?: boolean } = {},
): Promise<ProjectCrewReportData> {
  if (!projectId) throw new Error('CREW_REPORT_PROJECT_REQUIRED');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || startDate > endDate) {
    throw new Error('CREW_REPORT_DATE_RANGE_INVALID');
  }

  await ensureAuth();
  const actor = getCurrentRealFirebaseUser();
  if (!actor) throw new Error('CREW_REPORT_AUTH_REQUIRED');
  const roleInfo = await fetchProjectUserRoleFromCloud(projectId, actor);
  if (roleInfo.verification !== 'verified' || !roleInfo.allowed) {
    throw new Error('CREW_REPORT_ACCESS_DENIED');
  }

  const projectRef = doc(db, 'projects', projectId);
  const crewQuery = query(
    collection(db, 'projects', projectId, 'crew_records'),
    where('date', '>=', startDate),
    where('date', '<=', endDate),
    orderBy('date', 'asc'),
  );
  const teamsRef = collection(db, 'projects', projectId, 'teams');
  const floorPlansRef = collection(db, 'projects', projectId, 'floor_plans');
  const sharedSettingsRef = doc(db, 'projects', projectId, 'settings', 'shared');
  const readDocs = options.serverOnly ? getDocsFromServer : getDocs;
  const readDoc = options.serverOnly ? getDocFromServer : getDoc;

  const [projectSnap, crewSnap, teamsSnap] = await Promise.all([
    readDoc(projectRef),
    readDocs(crewQuery),
    readDocs(teamsRef),
  ]);
  if (!projectSnap.exists()) throw new Error('CREW_REPORT_PROJECT_NOT_FOUND');

  // Structure metadata is additive for reporting. If an older Ruleset/project cannot
  // read it, keep the verified crew report available instead of fabricating values.
  const [floorPlansSnap, sharedSettingsSnap] = await Promise.all([
    readDocs(floorPlansRef).catch((err) => {
      console.warn('Crew report floor structure read warning:', err);
      return null;
    }),
    readDoc(sharedSettingsRef).catch((err) => {
      console.warn('Crew report shared settings read warning:', err);
      return null;
    }),
  ]);

  const projectMeta = projectSnap.data();
  const records = crewSnap.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .filter((item: any) => item?.deleted !== true && !item?.deletedAt);
  const teams = teamsSnap.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .filter((item: any) => item?.deleted !== true && !item?.deletedAt);
  const floorPlans = floorPlansSnap
    ? floorPlansSnap.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .filter((item: any) => item?.deleted !== true && !item?.deletedAt)
        .sort((a: any, b: any) => Number(a?.order || 0) - Number(b?.order || 0))
    : [];
  const sharedSettings = sharedSettingsSnap?.exists() ? sharedSettingsSnap.data() : undefined;

  return {
    projectId,
    projectName: String(projectMeta?.name || projectId),
    projectLocation: String(projectMeta?.projectLocation || ''),
    contractorName: String(projectMeta?.contractorName || ''),
    records,
    teams,
    floorPlans,
    structureConfig: sharedSettings?.structure as ProjectStructureConfig | undefined,
    updatedAt: cloudTimestampToMillis(projectMeta?.updatedAt),
  };
}

/**
 * Fetch a single project from Cloud by ID
 */
export async function fetchProjectFromCloud(projectId: string, options?: { serverOnly?: boolean; forBackup?: boolean }): Promise<CloudProjectRecord | null> {
  try {
    await ensureAuth();
    const snap = options?.serverOnly
      ? await getDocFromServer(doc(db, 'projects', projectId))
      : await getDoc(doc(db, 'projects', projectId));
    if(options?.forBackup && (!options.serverOnly || snap.metadata.fromCache || snap.metadata.hasPendingWrites))throw Error('Dữ liệu dự án chưa được máy chủ xác nhận.');
    if (!snap.exists()) return null;

    const meta = snap.data();
    
    // Schema v2+ stores business data in subcollections; reconstruct a full project snapshot.
    if (Number(meta.schemaVersion || 0) >= 2) {
      const payload: any = {
        projectName: meta.name,
        contractorName: meta.contractorName || '',
        inspectorName: meta.inspectorName || '',
        projectLocation: meta.projectLocation || '',
        updatedAt: meta.updatedAt || 0,
        ...(options?.forBackup?{tombstones:{}}:{}),
      };

      const subNames = REALTIME_COLLECTIONS;

      const actor = getCurrentRealFirebaseUser();
      let canViewFinancials = false;
      if (actor) {
        const roleInfo = await fetchProjectUserRoleFromCloud(projectId, actor);
        if (options?.serverOnly && roleInfo.verification !== 'verified') {
          throw new Error('WORK_VOLUME_FINANCIAL_ROLE_UNAVAILABLE');
        }
        canViewFinancials = roleInfo.verification === 'verified' && roleInfo.allowed && roleInfo.role === 'ADMIN';
      }
      const financials = canViewFinancials
        ? await readWorkVolumeFinancials(projectId, Boolean(options?.serverOnly), true)
        : new Map<string, any>();
      for (const { cloudName, stateKey } of subNames) {
        const querySnap = options?.serverOnly
          ? await getDocsFromServer(collection(db, 'projects', projectId, cloudName))
          : await getDocs(collection(db, 'projects', projectId, cloudName));
        if(options?.forBackup&&(querySnap.metadata.fromCache||querySnap.metadata.hasPendingWrites))throw Error('Dữ liệu '+cloudName+' chưa được máy chủ xác nhận.');
        const list: any[] = [];
        querySnap.forEach((docSnap) => {
          const data = docSnap.data();
          if(options?.forBackup&&(data.deleted===true||data.deletedAt)){
            const deletionTime=cloudTimestampToMillis(data.deletedAt||data.updatedAt);
            if(deletionTime>0)payload.tombstones[stateKey+'_'+docSnap.id]=deletionTime;
            return;
          }
          if (!data.deleted) {
            const item = { id: docSnap.id, ...data } as any;
            if (stateKey === 'workVolumes') {
              const financial = financials.get(docSnap.id);
              item.unitPrice = financial ? normalizeUnitPrice(financial.unitPrice) : 0;
              const inputExpressions = { ...(item.inputExpressions || {}) };
              delete inputExpressions.unitPrice;
              if (canViewFinancials && typeof financial?.unitPriceExpression === 'string' && financial.unitPriceExpression.trim()) {
                inputExpressions.unitPrice = financial.unitPriceExpression.trim();
              }
              item.inputExpressions = Object.keys(inputExpressions).length ? inputExpressions : undefined;
            }
            list.push(item);
          }
        });
        if (stateKey === 'floorPlans' && Array.isArray(list)) {
          list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        }
        if (stateKey === 'workVolumes') list.sort(compareWorkVolumeManualOrder);
        payload[stateKey] = list;
      }

      return {
        id: projectId,
        name: meta.name,
        syncCode: meta.syncCode,
        updatedAt: meta.updatedAt || 0,
        updatedBy: meta.updatedBy || 'device',
        data: {
          id: projectId,
          name: meta.name,
          syncCode: meta.syncCode,
          payload
        }
      } as CloudProjectRecord;
    }

    // Legacy fallback
    return meta as CloudProjectRecord;
  } catch (err) {
    console.error("Firestore Get Error:", err);
    return null;
  }
}

/**
 * Listen for real-time changes using subcollections (for multi-device concurrent sync)
 */
export function subscribeToProjectRealtime(
  projectId: string,
  onMetadataUpdate: (metadata: { projectName: string; contractorName: string; inspectorName: string; projectLocation: string; updatedAt: number; deleted: boolean }) => void,
  onSubcollectionUpdate: (subcollectionName: string, items: any[], isInitial: boolean, isPatch?: boolean) => void,
  onError?: (err: any) => void,
  options: { includeFinancials?: boolean } = {},
) {
  const unsubscribers: (() => void)[] = [];
  let isCancelled = false;
  const includeFinancials = options.includeFinancials === true;
  let financialReady = !includeFinancials;
  let workVolumeInitialPending = false;
  const workVolumeRaw = new Map<string, any>();
  const workVolumeFinancials = new Map<string, any>();
  const mergeWorkVolumeFinancials = (item: any) => {
    const financial = workVolumeFinancials.get(String(item?.id || ''));
    const inputExpressions = { ...(item?.inputExpressions || {}) };
    delete inputExpressions.unitPrice;
    if (includeFinancials && typeof financial?.unitPriceExpression === 'string' && financial.unitPriceExpression.trim()) {
      inputExpressions.unitPrice = financial.unitPriceExpression.trim();
    }
    return {
      ...item,
      unitPrice: includeFinancials ? normalizeUnitPrice(financial?.unitPrice) : 0,
      inputExpressions: Object.keys(inputExpressions).length ? inputExpressions : undefined,
    };
  };

  ensureAuth().then(() => {
    if (isCancelled) return;

    // 1. Listen for metadata changes
    const metaUnsub = onSnapshot(
      doc(db, 'projects', projectId),
      (snap) => {
        if (isCancelled) return;
        if (snap.exists()) {
          const data = snap.data();
          onMetadataUpdate({
            projectName: data.name || '',
            contractorName: data.contractorName || '',
            inspectorName: data.inspectorName || '',
            projectLocation: data.projectLocation || '',
            updatedAt: data.updatedAt || 0,
            deleted: data.deleted === true,
          });
        }
      },
      (err) => {
        console.warn('Metadata subscribe error:', err);
        if (onError) onError(err);
      }
    );
    unsubscribers.push(metaUnsub);

    // 2. ADMIN-only WorkVolume financial stream. Non-admin callers do not subscribe
    // at all. ADMIN holds the initial workVolumes emission until the first financial
    // snapshot is ready so autosave can never observe a transient unitPrice=0 state.
    if (includeFinancials) {
      const financialUnsub = onSnapshot(
        collection(db, 'projects', projectId, WORK_VOLUME_FINANCIAL_COLLECTION),
        (snap) => {
          if (isCancelled) return;
          workVolumeFinancials.clear();
          snap.forEach((row) => {
            const data = row.data();
            if (data?.deleted !== true) workVolumeFinancials.set(row.id, data);
          });
          const wasReady = financialReady;
          financialReady = true;
          if (workVolumeRaw.size > 0) {
            const merged = Array.from(workVolumeRaw.values()).map(mergeWorkVolumeFinancials)
              .sort(compareWorkVolumeManualOrder);
            onSubcollectionUpdate('workVolumes', merged, workVolumeInitialPending && !wasReady, false);
            workVolumeInitialPending = false;
          }
        },
        (err) => {
          // Financial access is expected for ADMIN. Do not emit price-zero WorkVolumes
          // on an authorization/network failure; keep Cloud bootstrap fail-closed.
          console.warn('[Financial isolation] ADMIN financial realtime unavailable:', err);
          if (onError) onError(err);
        },
      );
      unsubscribers.push(financialUnsub);
    }

    // 3. Listen for each business subcollection changes
    const subNames = REALTIME_COLLECTIONS;

    subNames.forEach(({ cloudName, stateKey }) => {
      let isFirst = true;
      const unsub = onSnapshot(
        collection(db, 'projects', projectId, cloudName),
        (snap) => {
          if (isCancelled) return;
          if (isFirst) {
            const items: any[] = [];
            snap.forEach((docSnap) => {
              const raw = { id: docSnap.id, ...docSnap.data() };
              if (stateKey === 'workVolumes') {
                workVolumeRaw.set(docSnap.id, raw);
                items.push(mergeWorkVolumeFinancials(raw));
              } else {
                items.push(raw);
              }
            });
            if (stateKey === 'floorPlans') {
              items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
            }
            if (stateKey === 'workVolumes') items.sort(compareWorkVolumeManualOrder);
            if (stateKey === 'workVolumes' && includeFinancials && !financialReady) {
              workVolumeInitialPending = true;
              isFirst = false;
              return;
            }
            onSubcollectionUpdate(stateKey, items, true, false);
            isFirst = false;
            return;
          }

          // After bootstrap, send only changed documents. This avoids rebuilding and reconciling
          // an entire project collection on every phone/PC edit.
          const changedItems = snap.docChanges().map((change) => {
            const raw = { id: change.doc.id, ...change.doc.data(), __firestoreChangeType: change.type };
            if (stateKey === 'workVolumes') {
              if (change.type === 'removed') workVolumeRaw.delete(change.doc.id);
              else workVolumeRaw.set(change.doc.id, raw);
              return mergeWorkVolumeFinancials(raw);
            }
            return raw;
          });
          if (changedItems.length > 0) {
            if (stateKey === 'workVolumes' && includeFinancials && !financialReady) {
              workVolumeInitialPending = true;
              return;
            }
            onSubcollectionUpdate(stateKey, changedItems, false, true);
          }
        },
        (err) => {
          console.warn(`Subcollection ${cloudName} subscribe error:`, err);
          if (onError) onError(err);
        }
      );
      unsubscribers.push(unsub);
    });
  }).catch((err) => {
    console.warn('ensureAuth failed before subscribeToProjectRealtime:', err);
    if (onError) onError(err);
  });

  return () => {
    isCancelled = true;
    console.debug('[project realtime] unsubscribe', projectId, 'listeners=', unsubscribers.length);
    unsubscribers.splice(0).forEach((unsub) => unsub());
  };
}

/**
 * Legacy single-document snapshot fallback listener
 */
export function subscribeToCloudProject(projectId: string, onUpdate: (data: CloudProjectRecord) => void, onError?: (err: any) => void) {
  return onSnapshot(
    doc(db, 'projects', projectId),
    (snap) => {
      if (snap.exists()) {
        onUpdate(snap.data() as CloudProjectRecord);
      }
    },
    (err) => {
      console.warn("Firestore Snapshot Error:", err);
      if (onError) onError(err);
    }
  );
}


export interface ProjectAuditCloudEntry {
  id?: string;
  projectId: string;
  userUid?: string;
  userEmail?: string;
  userName?: string;
  actorRole?: string;
  deviceId?: string;
  deviceName?: string;
  platform?: string;
  clientType?: 'WEB' | 'APK' | 'DESKTOP';
  browser?: string;
  appVersion?: string;
  module?: string;
  action: string;
  recordId?: string;
  description?: string;
  details?: string;
  changedFields?: Record<string, { before: any; after: any }>;
  beforeData?: any;
  afterData?: any;
  createdAt?: any;
  clientTimestamp: number;
  timestamp?: number;
  syncStatus?: 'SYNCED' | 'PENDING';
}

function getClientAuditContext() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'server';
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const search = typeof window !== 'undefined' ? String(window.location?.search || '') : '';
  const isAndroidShell = Boolean(w.AndroidBridge);
  const isDesktopShell = Boolean(
    w.electronAPI
    || w.__TAURI__
    || w.chrome?.webview
    || /(?:^|[?&])app=desktop(?:&|$)/i.test(search)
  );
  const clientType: 'WEB' | 'APK' | 'DESKTOP' = isAndroidShell ? 'APK' : (isDesktopShell ? 'DESKTOP' : 'WEB');
  const platform = typeof navigator !== 'undefined' ? (navigator.platform || (/Android/i.test(ua) ? 'Android' : 'Web')) : 'server';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Unknown';
  return { clientType, platform, browser, appVersion: String((import.meta as any).env?.VITE_APP_VERSION || 'web') };
}

export interface ProjectPresenceEntry {
  projectId: string;
  uid: string;
  email: string;
  displayName?: string;
  role?: string;
  module: string;
  clientType: 'WEB' | 'APK' | 'DESKTOP';
  platform?: string;
  browser?: string;
  deviceId: string;
  deviceName?: string;
  appVersion?: string;
  lastSeen?: any;
  serverSnapshotVerified?: boolean;
  lastLoginAt?: number;
  clientLastSeen: number;
  updatedAt: number;
}

export async function updateProjectPresence(projectId: string, module: string, role?: string): Promise<void> {
  const normalizedProjectId = String(projectId || '').trim();
  const user = getCurrentRealFirebaseUser();
  if (!normalizedProjectId || !user || user.isAnonymous || !user.email) return;
  const now = Date.now();
  const ctx = getClientAuditContext();
  // Firebase Auth's account-level lastSignInTime is distinct from the heartbeat.
  const lastLoginAt = Date.parse(user.metadata?.lastSignInTime || '');
  await setDoc(
    doc(db, 'projects', normalizedProjectId, 'presence', user.uid),
    sanitizePayloadForCloud({
      projectId: normalizedProjectId,
      uid: user.uid,
      email: normalizeEmail(user.email),
      displayName: user.displayName || '',
      role: String(role || ''),
      module: String(module || 'unknown').slice(0, 48),
      deviceId: getDeviceId(),
      deviceName: getDeviceName(),
      ...ctx,
      lastSeen: serverTimestamp(),
      lastLoginAt: Number.isFinite(lastLoginAt) && lastLoginAt > 0 && lastLoginAt <= now + 60_000 ? lastLoginAt : 0,
      clientLastSeen: now,
      updatedAt: now,
    }),
    { merge: true },
  );
}

export function subscribeProjectPresenceRealtime(
  projectId: string,
  onUpdate: (items: ProjectPresenceEntry[]) => void,
): () => void {
  const normalizedProjectId = String(projectId || '').trim();
  if (!normalizedProjectId) return () => {};
  let disposed = false;
  let snapshotUnsub: (() => void) | null = null;

  const attach = (user: User | null) => {
    snapshotUnsub?.();
    snapshotUnsub = null;
    if (disposed || !user) {
      if (!disposed) onUpdate([]);
      return;
    }
    snapshotUnsub = onSnapshot(
      collection(db, 'projects', normalizedProjectId, 'presence'),
      { includeMetadataChanges: true },
      (snap) => {
        if (disposed) return;
        // A cached snapshot cannot prove an account is currently online.
        onUpdate(snap.docs.map((row) => ({ ...row.data(), id: row.id, serverSnapshotVerified: !snap.metadata.fromCache } as any as ProjectPresenceEntry)));
      },
      (err) => {
        console.warn('Project presence realtime error:', err);
        if (!disposed) onUpdate([]);
      },
    );
  };

  attach(getCurrentRealFirebaseUser());
  const authUnsub = onAuthStateChanged(auth, attach);
  return () => {
    disposed = true;
    snapshotUnsub?.();
    authUnsub();
  };
}

export async function saveProjectAuditLog(projectId: string, entry: Omit<ProjectAuditCloudEntry, 'projectId' | 'id' | 'userUid' | 'userEmail' | 'userName' | 'deviceId' | 'deviceName' | 'clientTimestamp'> & { clientTimestamp?: number; timestamp?: number }): Promise<void> {
  if (!projectId) return;
  const user = getCurrentRealFirebaseUser();
  if (!user || user.isAnonymous || !user.email) return;
  const clientTimestamp = Number(entry.clientTimestamp || entry.timestamp || Date.now());
  const id = `activity_${clientTimestamp}_${Math.random().toString(36).slice(2, 10)}`;
  const ctx = getClientAuditContext();
  const description = entry.description || entry.details || entry.action;
  const roleInfo = entry.actorRole ? null : await fetchProjectUserRoleFromCloud(projectId, user).catch(() => null);
  await setDoc(doc(db, 'projects', projectId, 'activityLogs', id), sanitizePayloadForCloud({
    ...entry,
    id,
    projectId,
    userUid: user.uid,
    userEmail: normalizeEmail(user.email),
    userName: user.displayName || '',
    actorRole: entry.actorRole || roleInfo?.role || 'VIEWER',
    deviceId: getDeviceId(),
    deviceName: getDeviceName(),
    ...ctx,
    description,
    details: description,
    clientTimestamp,
    timestamp: clientTimestamp,
    createdAt: clientTimestamp,
    syncStatus: 'SYNCED',
  }));
}

export function subscribeProjectAuditLogsRealtime(projectId: string, onUpdate: (items: ProjectAuditCloudEntry[]) => void, maxItems = 200): () => void {
  if (!projectId) return () => {};
  let disposed = false;
  let snapshotUnsub: (() => void) | null = null;

  const attach = (user: User | null) => {
    snapshotUnsub?.();
    snapshotUnsub = null;
    if (disposed || !user) return;
    const q = query(collection(db, 'projects', projectId, 'activityLogs'), orderBy('clientTimestamp', 'desc'), limit(Math.max(1, Math.min(500, maxItems))));
    // includeMetadataChanges lets the UI distinguish a locally queued/offline audit write
    // from a server-acknowledged entry without mutating the append-only log document.
    snapshotUnsub = onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
      if (disposed) return;
      onUpdate(snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
        syncStatus: d.metadata.hasPendingWrites ? 'PENDING' : 'SYNCED',
      } as ProjectAuditCloudEntry)));
    }, (err) => console.warn('Project activity log realtime error:', err));
  };

  attach(getCurrentRealFirebaseUser());
  const authUnsub = onAuthStateChanged(auth, attach);
  return () => {
    disposed = true;
    snapshotUnsub?.();
    authUnsub();
  };
}

export async function fetchProjectAuditLogsFromCloud(projectId: string, maxItems = 200): Promise<ProjectAuditCloudEntry[]> {
  if (!projectId) return [];
  try {
    const q = query(collection(db, 'projects', projectId, 'activityLogs'), orderBy('clientTimestamp', 'desc'), limit(Math.max(1, Math.min(500, maxItems))));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() } as ProjectAuditCloudEntry));
  } catch (err) {
    console.warn('Error fetching project activity logs:', err);
    return [];
  }
}

export interface ProjectAuditLogRangeOptions {
  startMs: number;
  endMs: number;
  maxItems?: number;
  beforeMs?: number;
}

/**
 * Read an explicit audit-log time window from the authoritative Firestore server.
 * Security Center uses this on demand instead of keeping a 200-row realtime listener
 * alive while the audit tab is closed. This keeps cross-device history consistent and
 * makes Firestore reads proportional to what the admin actually asks to inspect.
 */
export async function fetchProjectAuditLogsRangeFromCloud(
  projectId: string,
  options: ProjectAuditLogRangeOptions,
): Promise<ProjectAuditCloudEntry[]> {
  if (!projectId) return [];
  const startMs = Math.max(0, Math.floor(Number(options?.startMs || 0)));
  const requestedEndMs = Math.max(startMs + 1, Math.floor(Number(options?.endMs || Date.now() + 1)));
  const beforeMs = Number(options?.beforeMs || 0);
  const endMs = beforeMs > 0 ? Math.min(requestedEndMs, Math.floor(beforeMs)) : requestedEndMs;
  if (endMs <= startMs) return [];
  const maxItems = Math.max(1, Math.min(200, Math.floor(Number(options?.maxItems || 80))));
  const q = query(
    collection(db, 'projects', projectId, 'activityLogs'),
    where('clientTimestamp', '>=', startMs),
    where('clientTimestamp', '<', endMs),
    orderBy('clientTimestamp', 'desc'),
    limit(maxItems),
  );
  const snap = await getDocsFromServer(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as ProjectAuditCloudEntry));
}


export interface ProjectSystemNotificationReadState {
  projectId: string;
  uid: string;
  email?: string;
  readThrough: number;
  updatedAt: number;
}

export function subscribeProjectSystemNotificationReadState(
  projectId: string,
  onUpdate: (state: ProjectSystemNotificationReadState | null) => void,
): () => void {
  if (!projectId) return () => {};
  let disposed = false;
  let snapshotUnsub: (() => void) | null = null;

  const attach = (user: User | null) => {
    snapshotUnsub?.();
    snapshotUnsub = null;
    if (disposed || !user) {
      if (!disposed) onUpdate(null);
      return;
    }
    snapshotUnsub = onSnapshot(
      doc(db, 'projects', projectId, 'notificationReads', user.uid),
      (snap) => {
        if (disposed) return;
        if (!snap.exists()) {
          onUpdate({
            projectId,
            uid: user.uid,
            email: normalizeEmail(user.email),
            readThrough: 0,
            updatedAt: 0,
          });
          return;
        }
        const data = snap.data() || {};
        onUpdate({
          projectId,
          uid: user.uid,
          email: normalizeEmail(data.email || user.email),
          readThrough: Math.max(0, Number(data.readThrough || 0)),
          updatedAt: Math.max(0, Number(data.updatedAt || 0)),
        });
      },
      (err) => {
        console.warn('System notification read-state realtime error:', err);
        if (!disposed) onUpdate(null);
      },
    );
  };

  attach(getCurrentRealFirebaseUser());
  const authUnsub = onAuthStateChanged(auth, attach);
  return () => {
    disposed = true;
    snapshotUnsub?.();
    authUnsub();
  };
}

export async function markProjectSystemNotificationsRead(projectId: string, readThrough: number): Promise<void> {
  if (!projectId) return;
  const user = getCurrentRealFirebaseUser();
  if (!user || user.isAnonymous || !user.email) throw new Error('AUTH_REQUIRED');
  const normalizedReadThrough = Math.max(0, Math.floor(Number(readThrough || Date.now())));
  await setDoc(
    doc(db, 'projects', projectId, 'notificationReads', user.uid),
    sanitizePayloadForCloud({
      projectId,
      uid: user.uid,
      email: normalizeEmail(user.email),
      readThrough: normalizedReadThrough,
      updatedAt: Date.now(),
    }),
    { merge: true },
  );
}

/**
 * Create a full system snapshot backup on Firebase Cloud
 */
export async function saveCloudBackup(backupName: string, allProjects: any[]): Promise<string> {
  const backupId = `backup_${Date.now()}`;
  try {
    await ensureAuth();
    const sanitizedProjects = sanitizePayloadForCloud(allProjects);
    
    const record: CloudBackupRecord = {
      id: backupId,
      backupName: backupName || `Bản sao lưu ${formatDateTime(new Date())}`,
      createdAt: new Date().toISOString(),
      projectCount: Array.isArray(sanitizedProjects) ? sanitizedProjects.length : 1,
      projects: sanitizedProjects,
      ownerUid: getCurrentAppUser() ? getCurrentAppUser()!.uid : null
    };

    await setDoc(doc(db, 'cloud_backups', backupId), record);
    return backupId;
  } catch (err) {
    console.error("Firestore Backup Write Error:", err);
    throw new Error('Không thể lưu bản sao lưu lên Đám Mây: Dung lượng dữ liệu quá lớn hoặc mạng yếu.');
  }
}

/**
 * Save user profile and check pending invitations upon Google Login
 */
export async function registerCurrentDevice(): Promise<void> {
  const user = getCurrentRealFirebaseUser();
  if (!user || !user.email) return;
  const ctx = getClientAuditContext();
  const deviceId = getDeviceId();
  await setDoc(doc(db, 'users', user.uid, 'devices', deviceId), {
    deviceId, deviceName: getDeviceName(), ...ctx, userEmail: normalizeEmail(user.email), lastActiveAt: Date.now()
  }, { merge: true });
}

export async function saveUserProfileToCloud(user: { uid: string; email: string; displayName?: string; photoURL?: string }): Promise<void> {
  if (!user || !user.uid) return;
  try {
    const normalizedEmail = normalizeEmail(user.email);
    // 1. Save user profile
    await setDoc(doc(db, 'users', user.uid), {
      uid: user.uid,
      email: normalizedEmail,
      displayName: user.displayName || '',
      photoURL: user.photoURL || '',
      updatedAt: Date.now()
    }, { merge: true });
    await registerCurrentDevice().catch((err) => console.warn('Device registration warning:', err));

    // 2. Check pending invitations
    // 2. Check pending invitations using constrained queries.
    // Legacy builds wrote "email"; current builds write "invitedEmail".
    const invitationQueries = [
      query(collection(db, 'projectInvitations'), where('invitedEmail', '==', normalizedEmail)),
      query(collection(db, 'projectInvitations'), where('email', '==', normalizedEmail))
    ];
    const handledInvitationIds = new Set<string>();
    for (const invQuery of invitationQueries) {
      const invSnap = await getDocs(invQuery).catch((err) => {
        console.warn('Pending invitation query skipped:', err);
        return null;
      });
      if (!invSnap) continue;

      for (const invDoc of invSnap.docs) {
        if (handledInvitationIds.has(invDoc.id)) continue;
        handledInvitationIds.add(invDoc.id);
        const data = invDoc.data();
        const inviteEmail = normalizeEmail(data?.invitedEmail || data?.email);
        if (data && inviteEmail === normalizedEmail && data.projectId) {
          const acceptedRole = data.role || 'EDITOR';
          let memberMaterialized = false;
          let userIndexPersisted = false;
          try {
            await writeProjectMemberDocs(data.projectId, {
              uid: user.uid,
              email: normalizedEmail,
              displayName: user.displayName || '',
              role: acceptedRole,
              active: true
            });
            memberMaterialized = true;
          } catch (err) {
            console.warn('Could not materialize invitation as UID member:', err);
          }

          // The invited user is the only principal allowed to update users/{uid}.
          // CRITICAL: never delete the invitation until this durable discovery index
          // succeeds. Older builds deleted first and could leave a valid member with
          // "Danh sách dự án (0)" after a transient write failure.
          try {
            await registerProjectForCurrentUser(
              String(data.projectId),
              String(data.projectName || data.name || data.projectId),
              acceptedRole,
            );
            userIndexPersisted = true;
          } catch (err) {
            console.warn('Could not register accepted project for current user:', err);
          }

          if (memberMaterialized && userIndexPersisted) {
            await deleteDoc(doc(db, 'projectInvitations', invDoc.id)).catch(() => {});
          }
        }
      }
    }
  } catch (err) {
    console.warn('saveUserProfileToCloud error:', err);
  }
}

/**
 * SUPER ADMIN remote PIN invalidation. PIN/hash never leaves the device.
 */
export async function requestProjectMemberPinReset(projectId: string, memberEmail: string, reason = 'SUPER ADMIN remote reset'): Promise<number> {
  const actor = getCurrentRealFirebaseUser();
  const normalizedEmail = normalizeEmail(memberEmail);
  if (!actor || !isSuperAdminEmail(actor.email)) throw new Error('Chỉ SUPER ADMIN được reset PIN từ xa.');
  if (!projectId || !normalizedEmail) throw new Error('Thiếu project hoặc email user cần reset PIN.');
  const memberRef = doc(db, 'projects', projectId, 'members', normalizedEmail);
  const memberSnap = await getDocFromServer(memberRef);
  if (!memberSnap.exists()) throw new Error('User chưa có member record trong dự án này.');
  const epoch = Date.now();
  await setDoc(memberRef, {
    pinResetEpoch: epoch,
    pinResetByUid: actor.uid,
    pinResetByEmail: normalizeEmail(actor.email),
    pinResetReason: String(reason || '').slice(0, 240),
    updatedAt: epoch,
  }, { merge: true });
  await saveProjectAuditLog(projectId, {
    timestamp: epoch,
    action: 'SECURITY_CONFIG_CHANGE',
    description: `SUPER ADMIN yêu cầu reset PIN từ xa cho ${normalizedEmail}`,
    details: `Remote PIN reset: ${normalizedEmail}`,
    module: 'security',
    syncStatus: 'PENDING',
  }).catch(() => {});
  return epoch;
}

export function subscribeCurrentUserPinResetRealtime(projectId: string, user: User, onResetEpoch: (epoch: number) => void): () => void {
  const email = normalizeEmail(user?.email);
  if (!projectId || !email) return () => {};
  return onSnapshot(doc(db, 'projects', projectId, 'members', email), (snap) => {
    if (!snap.exists()) return;
    const epoch = Number(snap.data()?.pinResetEpoch || 0);
    if (Number.isFinite(epoch) && epoch > 0) onResetEpoch(epoch);
  }, (err) => console.warn('Remote PIN reset subscription warning:', err));
}

/**
 * Add or update project member in Cloud by email/UID
 */
export async function saveProjectMemberToCloud(
  projectId: string,
  member: { email: string; role: string; assignedAt?: number; uid?: string }
): Promise<void> {
  if (!projectId || !member.email) return;
  try {
    const normalizedEmail = normalizeEmail(member.email);
    const targetUid = member.uid;

    await writeProjectMemberDocs(projectId, {
      uid: targetUid,
      email: normalizedEmail,
      role: member.role,
      active: true,
      assignedAt: member.assignedAt
    });

    // Converge every legacy UID alias for this email to the canonical role. This is
    // idempotent and prevents a stale physical row from resurfacing on older clients.
    const memberRows = await getDocs(collection(db, 'projects', projectId, 'members'));
    for (const memberRow of memberRows.docs) {
      const rowData = memberRow.data();
      const rowEmail = normalizeEmail(rowData?.email || (memberRow.id.includes('@') ? memberRow.id : ''));
      if (!rowEmail || rowEmail !== normalizedEmail || memberRow.id.toLowerCase() === normalizedEmail) continue;
      await setDoc(doc(db, 'projects', projectId, 'members', memberRow.id), {
        email: normalizedEmail,
        role: member.role,
        active: true,
        updatedAt: Date.now(),
      }, { merge: true });
    }

    const projectSnap = await getDoc(doc(db, 'projects', projectId));
    const projectName = projectSnap.exists() ? String(projectSnap.data()?.name || projectId) : projectId;

    // Write the backward-compatible invitation FIRST. The production project currently
    // still has V6.2.1 Rules because GitHub's service account cannot deploy newer Rules
    // (HTTP 403 firebaserules.rulesets.test). Under those Rules projectAccess is denied,
    // but projectInvitations is allowed. Previously the projectAccess failure aborted this
    // function before the invitation was created, leaving a visible member row in ADMIN
    // while VIEWER/EDITOR saw "Danh sách dự án (0)".
    await ensureProjectInvitationIndex(projectId, normalizedEmail, member.role, projectName);

    // Newer discovery index is an optimization only. Do not make membership assignment
    // fail if its Rules have not been deployed yet.
    await writeProjectAccessIndex(projectId, normalizedEmail, member.role, projectName, true).catch((err) => {
      console.warn('projectAccess index unavailable; invitation compatibility path remains active:', err);
    });
  } catch (err) {
    console.warn('saveProjectMemberToCloud error:', err);
    throw err;
  }
}

/**
 * Remove project member from Cloud
 */
export async function removeProjectMemberFromCloud(projectId: string, email: string, uid?: string): Promise<void> {
  if (!projectId || !email) return;
  try {
    const normalizedEmail = normalizeEmail(email);
    const aliasIds = new Set<string>([normalizedEmail]);
    if (uid) aliasIds.add(uid);
    const membersSnap = await getDocs(collection(db, 'projects', projectId, 'members'));
    membersSnap.forEach((mDoc) => {
      const mData = mDoc.data();
      const rowEmail = normalizeEmail(mData?.email || (mDoc.id.includes('@') ? mDoc.id : ''));
      if (rowEmail === normalizedEmail) aliasIds.add(mDoc.id);
    });

    // Fail closed: materialize an authoritative canonical tombstone FIRST. Rules and
    // all gateways treat canonical email as authoritative, so a stale UID alias can
    // never resurrect access if cleanup of a legacy row fails midway.
    const canonicalRef = doc(db, 'projects', projectId, 'members', normalizedEmail);
    const revokedAt = Date.now();
    await setDoc(canonicalRef, {
      email: normalizedEmail,
      role: 'VIEWER',
      active: false,
      revokedAt,
      revokedByUid: getCurrentRealFirebaseUser()?.uid || '',
      revokedByEmail: normalizeEmail(getCurrentRealFirebaseUser()?.email),
      updatedAt: revokedAt,
    }, { merge: true });
    const verified = await getDocFromServer(canonicalRef);
    if (!verified.exists() || verified.data()?.active !== false) {
      throw new Error('MEMBER_REVOKE_VERIFY_FAILED');
    }

    // Keep the canonical tombstone. Only best-effort delete legacy UID aliases.
    for (const memberDocId of aliasIds) {
      if (memberDocId.toLowerCase() === normalizedEmail) continue;
      await deleteDoc(doc(db, 'projects', projectId, 'members', memberDocId)).catch((err) => {
        console.warn('Legacy member alias cleanup deferred:', memberDocId, err);
      });
    }

    await deleteDoc(doc(db, 'projectAccess', projectAccessDocId(projectId, normalizedEmail))).catch(() => {});

    const invId = `${projectId}_${normalizedEmail}`;
    await deleteDoc(doc(db, 'projectInvitations', invId)).catch(() => {});
    const legacyInvId = `${projectId}_${normalizedEmail.replace(/[^a-zA-Z0-9]/g, '_')}`;
    await deleteDoc(doc(db, 'projectInvitations', legacyInvId)).catch(() => {});
  } catch (err) {
    console.warn('removeProjectMemberFromCloud error:', err);
    throw err;
  }
}


export type MultiProjectMemberAccessRole = 'ADMIN' | 'EDITOR' | 'VIEWER' | null;

export interface MultiProjectMemberAccessChange {
  projectId: string;
  projectName?: string;
  email: string;
  role: MultiProjectMemberAccessRole;
  assignedAt?: number;
}

export interface MultiProjectMemberAccessResult {
  changed: number;
  verified: number;
  verificationWarnings: number;
  cleanupWarnings: number;
}

/**
 * Apply one target account's access changes across several projects as one canonical
 * Firestore batch. The batch contains every canonical email member document and any
 * legacy UID aliases for that email, so a failure on one project cannot leave another
 * project's authoritative membership half-updated.
 *
 * Discovery indexes are deliberately NOT authorization sources. Grant invitations are
 * included in the atomic batch because older clients need them to discover access.
 * projectAccess and revoke-index cleanup happen after commit as best-effort metadata;
 * Firestore Rules still resolve access from projects/{projectId}/members.
 */
export async function applyProjectMemberAccessChangesAtomically(
  changes: MultiProjectMemberAccessChange[],
): Promise<MultiProjectMemberAccessResult> {
  if (!Array.isArray(changes) || changes.length === 0) {
    return { changed: 0, verified: 0, verificationWarnings: 0, cleanupWarnings: 0 };
  }

  const actor = getCurrentRealFirebaseUser();
  if (!actor?.uid || !actor.email) {
    throw new Error('Cần đăng nhập Google để lưu phân quyền nhiều dự án.');
  }

  const actorEmail = normalizeEmail(actor.email);
  const seenProjects = new Set<string>();
  const prepared: Array<{
    projectId: string;
    projectName: string;
    email: string;
    role: MultiProjectMemberAccessRole;
    assignedAt: number;
    aliasIds: string[];
  }> = [];

  for (const change of changes) {
    const projectId = String(change?.projectId || '').trim();
    const email = normalizeEmail(change?.email);
    if (!projectId || !email) throw new Error('Thiếu projectId hoặc email khi lưu quyền nhiều dự án.');
    if (seenProjects.has(projectId)) throw new Error('Một dự án bị lặp trong giao dịch phân quyền nhiều dự án.');
    seenProjects.add(projectId);
    if (isSuperAdminEmail(email)) {
      throw new Error('SUPER ADMIN dùng quyền hệ thống riêng và không được đổi role dự án tại bảng này.');
    }

    const requestedRole = change.role === null ? null : String(change.role || '').toUpperCase();
    if (requestedRole !== null && requestedRole !== 'ADMIN' && requestedRole !== 'EDITOR' && requestedRole !== 'VIEWER') {
      throw new Error('Role dự án không hợp lệ.');
    }

    const [liveActorRole, projectSnap, membersSnap] = await Promise.all([
      fetchProjectUserRoleFromCloud(projectId, actor),
      getDocFromServer(doc(db, 'projects', projectId)),
      getDocsFromServer(collection(db, 'projects', projectId, 'members')),
    ]);

    if (
      liveActorRole.verification !== 'verified'
      || !liveActorRole.allowed
      || liveActorRole.role !== 'ADMIN'
    ) {
      throw new Error('Bạn không còn quyền ADMIN trên một dự án trong giao dịch. Chưa ghi thay đổi nào.');
    }
    if (!projectSnap.exists() || projectSnap.data()?.deleted === true) {
      throw new Error('Một dự án không còn tồn tại hoặc đã nằm trong Thùng rác. Chưa ghi thay đổi nào.');
    }

    const projectData = projectSnap.data();
    const ownerEmail = normalizeEmail(projectData?.ownerEmail);
    if (ownerEmail && ownerEmail === email && requestedRole !== 'ADMIN') {
      throw new Error('Không thể hạ quyền Project Owner. Chưa ghi thay đổi nào.');
    }
    if (email === actorEmail && requestedRole !== 'ADMIN') {
      throw new Error('Không thể hạ/thu hồi chính tài khoản đang thao tác trong bảng nhiều dự án.');
    }

    const byEmail = new Map<string, { id: string; data: any }>();
    const aliasIds: string[] = [];
    membersSnap.docs.forEach((memberDoc) => {
      const data = memberDoc.data();
      const rowEmail = normalizeEmail(data?.email || (memberDoc.id.includes('@') ? memberDoc.id : ''));
      if (!rowEmail) return;
      const existing = byEmail.get(rowEmail);
      const canonical = memberDoc.id.toLowerCase() === rowEmail;
      const existingCanonical = String(existing?.id || '').toLowerCase() === rowEmail;
      if (!existing || canonical || (!existingCanonical && Number(data?.updatedAt || 0) >= Number(existing?.data?.updatedAt || 0))) {
        byEmail.set(rowEmail, { id: memberDoc.id, data });
      }
      if (rowEmail === email && memberDoc.id.toLowerCase() !== email) aliasIds.push(memberDoc.id);
    });

    const adminEmails = new Set<string>();
    byEmail.forEach(({ data }, memberEmail) => {
      if (data?.active !== false && normalizeProjectRole(data?.role) === 'ADMIN') adminEmails.add(memberEmail);
    });
    if (ownerEmail) adminEmails.add(ownerEmail);

    const currentTarget = byEmail.get(email)?.data;
    if (
      currentTarget?.active !== false
      && normalizeProjectRole(currentTarget?.role) === 'ADMIN'
      && requestedRole !== 'ADMIN'
      && adminEmails.size <= 1
    ) {
      throw new Error('Không thể hạ quyền ADMIN cuối cùng. Hãy thêm/chuyển một ADMIN khác trước.');
    }

    prepared.push({
      projectId,
      projectName: String(projectData?.name || change.projectName || projectId),
      email,
      role: requestedRole as MultiProjectMemberAccessRole,
      assignedAt: Number(change.assignedAt || Date.now()),
      aliasIds: Array.from(new Set(aliasIds)),
    });
  }

  const actorNow = getCurrentRealFirebaseUser();
  if (!actorNow?.uid || normalizeEmail(actorNow.email) !== actorEmail) {
    throw new Error('Phiên đăng nhập đã thay đổi trước khi ghi quyền. Chưa ghi thay đổi nào.');
  }

  const batch = writeBatch(db);
  const now = Date.now();
  let operationCount = 0;
  for (const row of prepared) {
    const canonicalRef = doc(db, 'projects', row.projectId, 'members', row.email);
    if (row.role === null) {
      const revokePayload = {
        email: row.email,
        role: 'VIEWER',
        active: false,
        revokedAt: now,
        revokedByUid: actor.uid,
        revokedByEmail: actorEmail,
        updatedAt: now,
      };
      batch.set(canonicalRef, revokePayload, { merge: true });
      operationCount++;
      for (const aliasId of row.aliasIds) {
        batch.set(doc(db, 'projects', row.projectId, 'members', aliasId), revokePayload, { merge: true });
        operationCount++;
      }
    } else {
      const memberPayload = {
        email: row.email,
        role: row.role,
        active: true,
        assignedAt: row.assignedAt,
        updatedAt: now,
      };
      batch.set(canonicalRef, memberPayload, { merge: true });
      operationCount++;
      for (const aliasId of row.aliasIds) {
        batch.set(doc(db, 'projects', row.projectId, 'members', aliasId), {
          email: row.email,
          role: row.role,
          active: true,
          updatedAt: now,
        }, { merge: true });
        operationCount++;
      }

      batch.set(doc(db, 'projectInvitations', row.projectId + '_' + row.email), {
        projectId: row.projectId,
        projectName: row.projectName,
        email: row.email,
        invitedEmail: row.email,
        role: row.role,
        createdByUid: actor.uid,
        updatedAt: serverTimestamp(),
      }, { merge: true });
      operationCount++;
    }
  }

  if (operationCount > 450) {
    throw new Error('Giao dịch có quá nhiều bản ghi. Hãy chia thành ít dự án hơn; chưa ghi thay đổi nào.');
  }

  await batch.commit();

  let verified = 0;
  let verificationWarnings = 0;
  for (const row of prepared) {
    try {
      const snap = await getDocFromServer(doc(db, 'projects', row.projectId, 'members', row.email));
      if (!snap.exists()) throw new Error('MEMBER_VERIFY_MISSING');
      const data = snap.data();
      if (row.role === null) {
        if (data?.active !== false) throw new Error('MEMBER_REVOKE_VERIFY_FAILED');
      } else if (data?.active === false || normalizeProjectRole(data?.role) !== row.role) {
        throw new Error('MEMBER_ROLE_VERIFY_FAILED');
      }
      verified++;
    } catch (err) {
      verificationWarnings++;
      console.warn('Multi-project member server verification warning:', row.projectId, err);
    }
  }

  let cleanupWarnings = 0;
  for (const row of prepared) {
    if (row.role === null) {
      await deleteDoc(doc(db, 'projectAccess', projectAccessDocId(row.projectId, row.email))).catch((err) => {
        cleanupWarnings++;
        console.warn('Multi-project projectAccess revoke cleanup warning:', row.projectId, err);
      });
      const invitationIds = new Set([
        row.projectId + '_' + row.email,
        row.projectId + '_' + row.email.replace(/[^a-zA-Z0-9]/g, '_'),
      ]);
      for (const invitationId of invitationIds) {
        await deleteDoc(doc(db, 'projectInvitations', invitationId)).catch((err) => {
          cleanupWarnings++;
          console.warn('Multi-project invitation revoke cleanup warning:', row.projectId, err);
        });
      }
    } else {
      await writeProjectAccessIndex(row.projectId, row.email, row.role, row.projectName, true).catch((err) => {
        cleanupWarnings++;
        console.warn('Multi-project projectAccess sync warning:', row.projectId, err);
      });
    }
  }

  return {
    changed: prepared.length,
    verified,
    verificationWarnings,
    cleanupWarnings,
  };
}

export interface ProjectTrashServerState {
  projectId: string;
  exists: boolean;
  deleted: boolean;
  deletedAt: number;
  expiresAt: number;
  retentionDays: number;
  expired: boolean;
  mutationId?: string;
}

export interface ProjectLifecycleReceipt extends ProjectTrashServerState {
  verified: true;
  action: 'delete' | 'restore';
}

function projectLifecycleMutationId(action: 'delete' | 'restore', projectId: string): string {
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${action}:${projectId}:${random}`;
}

function requireOnlineProjectLifecycle(): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('PROJECT_LIFECYCLE_REQUIRES_ONLINE');
  }
}

async function requireVerifiedProjectAdmin(projectId: string): Promise<User> {
  const user = getCurrentRealFirebaseUser();
  if (!user || !user.email) throw new Error('PROJECT_LIFECYCLE_AUTH_REQUIRED');
  const roleInfo = await fetchProjectUserRoleFromCloud(projectId, user, { allowDeletedProject: true });
  if (roleInfo.verification !== 'verified' || !roleInfo.allowed || roleInfo.role !== 'ADMIN') {
    throw new Error('PROJECT_LIFECYCLE_ADMIN_REQUIRED');
  }
  return user;
}

function projectTrashStateFromData(projectId: string, data: any, now = Date.now()): ProjectTrashServerState {
  const deletedAt = Number(data?.deletedAt || 0);
  const retentionRaw = Number(data?.trashRetentionDays || 7);
  const retentionDays = [3, 7, 15, 30, 60, 90].includes(retentionRaw) ? retentionRaw : 7;
  const explicitExpiresAt = Number(data?.trashExpiresAt || 0);
  const expiresAt = explicitExpiresAt || (deletedAt > 0 ? deletedAt + retentionDays * 24 * 60 * 60 * 1000 : 0);
  const deleted = data?.deleted === true;
  return {
    projectId,
    exists: true,
    deleted,
    deletedAt,
    expiresAt,
    retentionDays,
    expired: Boolean(deleted && expiresAt > 0 && expiresAt <= now),
    mutationId: String(data?.lifecycleMutationId || '') || undefined,
  };
}

/** Server-only project trash state. Local/cache state is never enough to authorize
 * destructive cleanup because another device may have restored the project. */
export async function fetchProjectDeletionStateFromServer(projectId: string): Promise<ProjectTrashServerState> {
  if (!projectId) return { projectId, exists: false, deleted: false, deletedAt: 0, expiresAt: 0, retentionDays: 7, expired: false };
  requireOnlineProjectLifecycle();
  const user = getCurrentRealFirebaseUser();
  if (!user || !user.email) throw new Error('PROJECT_LIFECYCLE_AUTH_REQUIRED');
  const snap = await getDocFromServer(doc(db, 'projects', projectId));
  if (!snap.exists()) return { projectId, exists: false, deleted: false, deletedAt: 0, expiresAt: 0, retentionDays: 7, expired: false };
  return projectTrashStateFromData(projectId, snap.data());
}

/**
 * Delete a project in Cloud and leave a verified Cloud tombstone. The local project
 * list must not change until this function returns its server-readback receipt.
 */
export async function deleteCloudProject(projectId: string, retentionDays = 7): Promise<ProjectLifecycleReceipt> {
  if (!projectId) throw new Error('PROJECT_LIFECYCLE_PROJECT_REQUIRED');
  requireOnlineProjectLifecycle();
  await ensureAuth();
  await requireVerifiedProjectAdmin(projectId);
  const now = Date.now();
  const safeRetentionDays = [3, 7, 15, 30, 60, 90].includes(Number(retentionDays)) ? Number(retentionDays) : 7;
  const expiresAt = now + safeRetentionDays * 24 * 60 * 60 * 1000;
  const mutationId = projectLifecycleMutationId('delete', projectId);
  const ref = doc(db, 'projects', projectId);
  try {
    await setDoc(ref, {
      id: projectId,
      deleted: true,
      deletedAt: now,
      trashRetentionDays: safeRetentionDays,
      trashExpiresAt: expiresAt,
      lifecycleMutationId: mutationId,
      lifecycleMutationType: 'delete',
      lifecycleMutationAt: now,
      updatedAt: now
    }, { merge: true });

    const verifiedSnap = await getDocFromServer(ref);
    if (!verifiedSnap.exists()) throw new Error('PROJECT_DELETE_VERIFY_MISSING_ROOT');
    const verified = projectTrashStateFromData(projectId, verifiedSnap.data());
    if (!verified.deleted || verified.mutationId !== mutationId || verified.expiresAt !== expiresAt) {
      throw new Error('PROJECT_DELETE_VERIFY_MISMATCH');
    }
    return { ...verified, verified: true, action: 'delete' };
  } catch (err) {
    console.warn('deleteCloudProject error:', err);
    throw err;
  }
}

/** Restore a project only while its server tombstone is still inside retention.
 * Subcollections are not duplicated/deleted during soft-delete, so restoring the root
 * makes the existing realtime data visible again without copying media/business data. */
export async function restoreCloudProject(projectId: string): Promise<ProjectLifecycleReceipt> {
  if (!projectId) throw new Error('PROJECT_LIFECYCLE_PROJECT_REQUIRED');
  requireOnlineProjectLifecycle();
  await ensureAuth();
  await requireVerifiedProjectAdmin(projectId);
  const ref = doc(db, 'projects', projectId);
  const beforeSnap = await getDocFromServer(ref);
  if (!beforeSnap.exists()) throw new Error('PROJECT_RESTORE_MISSING_ROOT');
  const before = projectTrashStateFromData(projectId, beforeSnap.data());
  if (!before.deleted) throw new Error('PROJECT_RESTORE_NOT_DELETED');
  if (before.expired) throw new Error('PROJECT_RESTORE_RETENTION_EXPIRED');

  const now = Date.now();
  const mutationId = projectLifecycleMutationId('restore', projectId);
  await setDoc(ref, {
    id: projectId,
    deleted: false,
    deletedAt: null,
    trashExpiresAt: null,
    lifecycleMutationId: mutationId,
    lifecycleMutationType: 'restore',
    lifecycleMutationAt: now,
    updatedAt: now,
  }, { merge: true });

  const verifiedSnap = await getDocFromServer(ref);
  if (!verifiedSnap.exists()) throw new Error('PROJECT_RESTORE_VERIFY_MISSING_ROOT');
  const verifiedData = verifiedSnap.data();
  if (verifiedData?.deleted === true || String(verifiedData?.lifecycleMutationId || '') !== mutationId) {
    throw new Error('PROJECT_RESTORE_VERIFY_MISMATCH');
  }
  const verified = projectTrashStateFromData(projectId, verifiedData);
  return { ...verified, verified: true, action: 'restore' };
}

/**
 * List all Cloud Backups
 */
export async function listCloudBackups(): Promise<CloudBackupRecord[]> {
  try {
    await ensureAuth();
    const q = query(collection(db, 'cloud_backups'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    const results: CloudBackupRecord[] = [];
    snap.forEach((docSnap) => {
      results.push(docSnap.data() as CloudBackupRecord);
    });
    return results;
  } catch (err) {
    console.warn("Firestore List Backups Error:", err);
    return [];
  }
}

/**
 * Delete a cloud backup
 */
export async function deleteCloudBackup(backupId: string): Promise<void> {
  try {
    await ensureAuth();
    await deleteDoc(doc(db, 'cloud_backups', backupId));
  } catch (err) {
    console.warn("Firestore Delete Backup Error:", err);
  }
}
