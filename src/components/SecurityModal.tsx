import { auditAccountKey, formatLatestAuditTime, MEMBER_AUDIT_LIMIT, summarizeLatestAudit } from '../utils/latestAuditActivity';
import { displaySearchTokens, matchesDisplaySearch } from '../utils/displaySearch';
import React, { useState, useEffect, useRef } from 'react';
import {
  Shield,
  ShieldCheck,
  Lock,
  Unlock,
  Key,
  Users,
  FileText,
  Clock,
  CheckCircle,
  AlertTriangle,
  Trash2,
  Download,
  Eye,
  EyeOff,
  UserCheck,
  RefreshCw,
  X,
  User as UserIcon,
  Crown,
  HardDrive,
  LogIn,
  LogOut,
  ChevronDown
} from 'lucide-react';
import {
  getStoredPinLockConfig,
  savePinLockConfig,
  getCurrentUserRole,
  setCurrentUserRole,
  clearAuditLogs,
  logAuditAction,
  ProjectMember,
  UserRole,
  AuditLogEntry,
  canManageMembers,
  canManageSecurity
} from '../utils/securityUtils';
import { hashPin, verifyPin } from '../utils/cryptoUtils';
import { signInWithGoogle, signOutFirebaseAccount, getCurrentFirebaseUser, fetchProjectUserRoleFromCloud, claimProjectOwnership, fetchProjectMembersFromCloud, fetchProjectAuditLogsRangeFromCloud, subscribeProjectMembersRealtime, repairProjectAccessIndexForProject, subscribeProjectMemberContactsRealtime, saveProjectMemberContactToCloud, fetchAccessibleMemberContactDirectory, saveProjectAuditLog, ProjectMemberContact, subscribeProjectPresenceRealtime, ProjectPresenceEntry } from '../lib/firebase';
import { saveTextFile } from '../utils/fileExport';
import { QuickSortBar } from './QuickSortBar';
import { confirmAsync } from '../utils/confirmAsync';
import { formatDateTime, toLocalDateInputValue, vietnamDateInputToDayStartMs } from '../utils/dateFormatter';
import { isSuperAdminEmail } from '../config/superAdmin';
import { ContactMenu } from './ContactMenu';
import { MultiProjectAccessPanel } from './MultiProjectAccessPanel';
import { shouldShowOwnerRecovery, type OwnerRecoverySnapshot } from '../utils/ownerRecoveryVisibility';

const ContactPhoneEditor: React.FC<{
  initialValue: string;
  saving: boolean;
  onSave: (value: string) => void;
  onCancel: () => void;
}> = ({ initialValue, saving, onSave, onCancel }) => {
  const [value, setValue] = useState(initialValue);
  return (
    <div className="flex flex-col min-[420px]:flex-row gap-1.5 items-stretch">
      <input
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Số điện thoại / Zalo"
        className="flex-1 min-w-0 px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-[11px] font-semibold focus:ring-2 focus:ring-indigo-500"
      />
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={() => onSave(value)}
          disabled={saving}
          className="flex-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-extrabold disabled:opacity-50"
        >
          {saving ? 'Đang lưu...' : 'Lưu'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-extrabold disabled:opacity-50"
        >
          Hủy
        </button>
      </div>
    </div>
  );
};

interface SecurityModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLockNow: () => void;
  entryPoint?: 'account' | 'switch' | 'rbac' | 'pin';
  onSafeAccountSignOut?: () => Promise<void>;
  signOutBlocked?: boolean;
  activeProjectId?: string;
  projects?: { id: string; name: string }[];
}

type AuditRangeMode = 'today' | 'yesterday' | '7d' | '30d' | 'date';
const AUDIT_PAGE_SIZE = 80;
const AUDIT_AUTO_MIN_ITEMS = 20;

// Business-day boundaries must be Vietnam midnight, not the user's device midnight.
const localDayStartFromInput = (value: string, fallbackMs = Date.now()) =>
  vietnamDateInputToDayStartMs(value, fallbackMs);

// Vietnam has no DST; UTC milliseconds are safe for business calendar-day steps.
const shiftLocalDays = (startMs: number, delta: number) => startMs + delta * 86_400_000;

const resolveAuditRange = (mode: AuditRangeMode, selectedDate: string) => {
  const todayStart = localDayStartFromInput(toLocalDateInputValue(new Date()));
  const tomorrowStart = shiftLocalDays(todayStart, 1);
  if (mode === 'yesterday') {
    return { startMs: shiftLocalDays(todayStart, -1), endMs: todayStart, label: 'Hôm qua' };
  }
  if (mode === '7d') {
    return { startMs: shiftLocalDays(todayStart, -6), endMs: tomorrowStart, label: '7 ngày gần đây' };
  }
  if (mode === '30d') {
    return { startMs: shiftLocalDays(todayStart, -29), endMs: tomorrowStart, label: '30 ngày gần đây' };
  }
  if (mode === 'date') {
    const startMs = localDayStartFromInput(selectedDate);
    return {
      startMs,
      endMs: shiftLocalDays(startMs, 1),
      label: `Ngày ${new Date(startMs).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`,
    };
  }
  return { startMs: todayStart, endMs: tomorrowStart, label: 'Hôm nay' };
};

const normalizeAuditCloudLogs = (cloudLogs: any[]): AuditLogEntry[] => cloudLogs.map((log: any) => ({
  ...log,
  timestamp: Number(log.clientTimestamp || log.timestamp || 0),
  details: log.description || log.details || log.action,
  userEmail: log.userEmail || log.actorEmail || '',
  userName: log.userName || log.actorName || '',
  actorEmail: log.userEmail || log.actorEmail || '',
  actorName: log.userName || log.actorName || '',
})) as AuditLogEntry[];

export const SecurityModal: React.FC<SecurityModalProps> = ({
  isOpen,
  onClose,
  onLockNow,
  entryPoint = 'pin',
  onSafeAccountSignOut,
  signOutBlocked = false,
  activeProjectId = 'default',
  projects = []
}) => {
  const [activeTab, setActiveTab] = useState<'account' | 'pin' | 'rbac' | 'audit'>('pin');

  // PIN state
  const [pinConfig, setPinConfig] = useState(getStoredPinLockConfig());
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [pinMsg, setPinMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showPinInput, setShowPinInput] = useState(false);

  // RBAC & Cloud Auth state
  const [currentRole, setRoleState] = useState<UserRole>(getCurrentUserRole());
  const [cloudUser, setCloudUser] = useState<any>(getCurrentFirebaseUser());
  const [cloudRoleInfo, setCloudRoleInfo] = useState<{ allowed: boolean; role: UserRole; isCloudSynced: boolean; ownerUid?: string; ownerEmail?: string; isOwner?: boolean } | null>(null);
  const [isCheckingCloud, setIsCheckingCloud] = useState<boolean>(false);
  const [ownerRecoverySnapshot, setOwnerRecoverySnapshot] = useState<OwnerRecoverySnapshot | null>(null);
  const [isClaiming, setIsClaiming] = useState<boolean>(false);
  const [claimMsg, setClaimMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isAccountBusy, setIsAccountBusy] = useState(false);
  const [accountMsg, setAccountMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [adminPinPrompt, setAdminPinPrompt] = useState<boolean>(false);
  const [adminPinInput, setAdminPinInput] = useState<string>('');
  const [adminPinError, setAdminPinError] = useState<string>('');

  // Project Members state
  const [selectedPid, setSelectedPid] = useState<string>(activeProjectId);
  const [memberAccessView, setMemberAccessView] = useState<'project' | 'multi'>('project');
  const [projectMembers, setProjectMembers] = useState<any[]>([]);
  const [projectPresence, setProjectPresence] = useState<ProjectPresenceEntry[]>([]);
  const [presenceNow, setPresenceNow] = useState(() => Date.now());
  const [memberContacts, setMemberContacts] = useState<Record<string, ProjectMemberContact>>({});
  const [sharedMemberContacts, setSharedMemberContacts] = useState<Record<string, ProjectMemberContact>>({});
  const [contactDrafts, setContactDrafts] = useState<Record<string, string>>({});
  const [editingContactEmail, setEditingContactEmail] = useState<string>('');
  const [savingContactEmail, setSavingContactEmail] = useState<string>('');
  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<UserRole>('EDITOR');
  const [isSavingMember, setIsSavingMember] = useState(false);
  const [memberMsg, setMemberMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const selectedPidRef = useRef(selectedPid);
  const cloudStatusRequestRef = useRef(0);
  const firstProjectId = projects[0]?.id || 'default';

  // Audit state
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [memberSortBy, setMemberSortBy] = useState<'email' | 'role' | 'assignedAt'>('email');
  const [memberSortOrder, setMemberSortOrder] = useState<'asc' | 'desc'>('asc');
  const [auditSortBy, setAuditSortBy] = useState<'date' | 'action' | 'user'>('date');
  const [auditSortOrder, setAuditSortOrder] = useState<'asc' | 'desc'>('desc');
  const [auditQuery, setAuditQuery] = useState('');
  const [auditUserFilter, setAuditUserFilter] = useState('all');
  const [auditModuleFilter, setAuditModuleFilter] = useState('all');
  const [auditClientFilter, setAuditClientFilter] = useState('all');
  const [auditRangeMode, setAuditRangeMode] = useState<AuditRangeMode>('today');
  const [auditSelectedDate, setAuditSelectedDate] = useState(() => toLocalDateInputValue(new Date()));
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditLoadingMore, setAuditLoadingMore] = useState(false);
  const [auditError, setAuditError] = useState('');
  const [auditHasMore, setAuditHasMore] = useState(false);
  const [auditLoadedRange, setAuditLoadedRange] = useState<{ projectId: string; startMs: number; endMs: number; label: string } | null>(null);
  const [memberAudit, setMemberAudit] = useState<{
    key:string; byEmail:Map<string, number>; truncated:boolean; failed:boolean;
  } | null>(null);

  const canManageProjectMembers = canManageMembers(currentRole);
  const canReadMemberContacts = currentRole === 'ADMIN' || currentRole === 'EDITOR';
  const isCompanySuperAdmin = isSuperAdminEmail(cloudUser?.email);
  const canManageSecuritySettings = canManageSecurity(currentRole);
  const canReadAudit = currentRole === 'ADMIN' || currentRole === 'EDITOR';
  const normalizedCloudEmail = String(cloudUser?.email || '').trim().toLowerCase();
  const memberAuditKey = JSON.stringify([selectedPid, cloudUser?.uid || '', normalizedCloudEmail]);
  const currentMemberAudit = memberAudit?.key === memberAuditKey ? memberAudit : null;
  const normalizedOwnerEmail = String(cloudRoleInfo?.ownerEmail || '').trim().toLowerCase();
  const hasDifferentCloudOwner = Boolean((cloudRoleInfo?.ownerUid || normalizedOwnerEmail) && !cloudRoleInfo?.isOwner && normalizedOwnerEmail && normalizedOwnerEmail !== normalizedCloudEmail);
  const canAttemptOwnerRecovery = isOpen && shouldShowOwnerRecovery(
    ownerRecoverySnapshot, selectedPid, getCurrentFirebaseUser(),
    typeof navigator !== 'undefined' && navigator.onLine, isCheckingCloud,
  );

  useEffect(() => {
    selectedPidRef.current = selectedPid;
  }, [selectedPid]);

  useEffect(() => {
    if (!canManageProjectMembers) {
      setNewMemberEmail('');
      setIsSavingMember(false);
      setMemberMsg(null);
    }
    if (!canReadAudit && activeTab === 'audit') setActiveTab('rbac');
  }, [canManageProjectMembers, canReadAudit, activeTab]);

  const refreshCloudStatus = async (pid: string) => {
    const requestId = ++cloudStatusRequestRef.current;
    setOwnerRecoverySnapshot(null);
    setIsCheckingCloud(true);
    try {
      const u = getCurrentFirebaseUser();
      if (requestId === cloudStatusRequestRef.current && selectedPidRef.current === pid) {
        setCloudUser(u);
      }
      if (u && pid) {
        const info = await fetchProjectUserRoleFromCloud(pid, u);
        if (requestId !== cloudStatusRequestRef.current || selectedPidRef.current !== pid) {
          return;
        }
        setCloudRoleInfo(info);
        const currentUser = getCurrentFirebaseUser();
        if (currentUser?.uid === u.uid && currentUser?.email === u.email && info.verification === 'verified' && navigator.onLine) {
          setOwnerRecoverySnapshot({ projectId: pid, uid: u.uid, email: u.email || '', info });
        }
        if (info.allowed && info.role) {
          setRoleState(info.role);
          setCurrentUserRole(info.role);
          // Attempt discovery repair for any authenticated member. Firestore Rules are the
          // final authority: only a real ADMIN/Owner can create invitations. This avoids
          // skipping repair because of a temporarily stale role read while keeping backend
          // security unchanged.
          repairProjectAccessIndexForProject(pid, true).catch((err) =>
            console.warn('Project access index repair warning:', err)
          );
        }
      } else {
        if (requestId === cloudStatusRequestRef.current && selectedPidRef.current === pid) {
          setCloudRoleInfo(null);
        }
      }
    } catch (e) {
      console.warn('Error refreshing cloud status in SecurityModal:', e);
    } finally {
      if (requestId === cloudStatusRequestRef.current && selectedPidRef.current === pid) {
        setIsCheckingCloud(false);
      }
    }
  };

  useEffect(() => {
    if (!isOpen) {
      // Do not reuse a previously verified result across modal sessions.
      cloudStatusRequestRef.current += 1;
      setOwnerRecoverySnapshot(null);
      setIsCheckingCloud(false);
      return;
    }
    const invalidate = () => {
      cloudStatusRequestRef.current += 1;
      setOwnerRecoverySnapshot(null);
      setIsCheckingCloud(false);
    };
    const reconnect = () => { void refreshCloudStatus(selectedPidRef.current); };
    window.addEventListener('offline', invalidate);
    window.addEventListener('online', reconnect);
    return () => {
      window.removeEventListener('offline', invalidate);
      window.removeEventListener('online', reconnect);
      invalidate();
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      // This modal remains mounted while closed. Reset only for a new entry-point
      // request; project metadata arriving during a session must NOT switch tabs.
      setActiveTab(entryPoint === 'account' || entryPoint === 'switch' ? 'account' : entryPoint);
    }
  }, [isOpen, entryPoint]);

  useEffect(() => {
    if (isOpen) {
      setPinConfig(getStoredPinLockConfig());
      const openingUser = getCurrentFirebaseUser();
      const openingRole = isSuperAdminEmail(openingUser?.email) ? 'ADMIN' : getCurrentUserRole();
      setRoleState(openingRole);
      if (openingRole === 'ADMIN') setCurrentUserRole('ADMIN');
      setAuditLogs([]);
      setAuditRangeMode('today');
      setAuditSelectedDate(toLocalDateInputValue(new Date()));
      setAuditError('');
      setAuditHasMore(false);
      setAuditLoadedRange(null);
      const pid = activeProjectId || firstProjectId;
      setSelectedPid(pid);
      setPinMsg(null);
      setClaimMsg(null);
      setAccountMsg(null);
      setNewPin('');
      setConfirmPin('');
      setCurrentPinInput('');
      setAdminPinPrompt(false);
      setAdminPinInput('');
      setAdminPinError('');
      setMemberMsg(null);
      refreshCloudStatus(pid);
    }
  }, [isOpen, activeProjectId, firstProjectId]);

  useEffect(() => {
    if (!isOpen || !selectedPid) {
      setProjectMembers([]);
      return;
    }
    let cancelled = false;
    setProjectMembers([]);
    setMemberMsg(null);
    refreshCloudStatus(selectedPid);

    // Firestore is the permission source of truth, but this modal-specific member
    // listener only needs to exist while Security Center is actually open.
    const unsubMembers = subscribeProjectMembersRealtime(selectedPid, (cloudMembers) => {
      if (cancelled || selectedPidRef.current !== selectedPid) return;
      const normalized = cloudMembers
        .filter((m: any) => m && m.email && m.active !== false)
        .map((m: any) => ({
          email: String(m.email).trim().toLowerCase(),
          uid: String(m.uid || (String(m.id || '').includes('@') ? '' : m.id || '')),
          displayName: String(m.displayName || '').trim(),
          role: (m.role || 'VIEWER') as UserRole,
          assignedAt: Number(m.assignedAt || m.updatedAt || Date.now()),
          pinResetEpoch: Number(m.pinResetEpoch || 0),
        }));
      setProjectMembers(normalized);
      refreshCloudStatus(selectedPid);
    });

    return () => { cancelled = true; unsubMembers(); };
  }, [isOpen, selectedPid]);

  useEffect(() => {
    setMemberAudit(null);
    if (!isOpen || activeTab !== 'rbac' || memberAccessView !== 'project' || !canReadAudit ||
        !selectedPid || !normalizedCloudEmail || cloudUser?.isAnonymous) return;
    let cancelled = false;
    const now = Date.now();
    // One bounded, server-only project read, no additional listener or writes.
    void fetchProjectAuditLogsRangeFromCloud(selectedPid, {
      startMs: 0, endMs: now + 1, maxItems: MEMBER_AUDIT_LIMIT,
    }).then((rows) => {
      if (cancelled || selectedPidRef.current !== selectedPid) return;
      const { byEmail } = summarizeLatestAudit(rows, selectedPid, now);
      setMemberAudit({ key:memberAuditKey, byEmail, truncated:rows.length >= MEMBER_AUDIT_LIMIT, failed:false });
    }).catch(() => {
      if (!cancelled && selectedPidRef.current === selectedPid) {
        setMemberAudit({ key:memberAuditKey, byEmail:new Map(), truncated:false, failed:true });
      }
    });
    return () => { cancelled = true; };
  }, [isOpen, activeTab, memberAccessView, canReadAudit, selectedPid, normalizedCloudEmail, cloudUser?.isAnonymous, memberAuditKey]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'audit' || !selectedPid || !canReadAudit) {
      setAuditLoading(false);
      return;
    }

    let cancelled = false;
    setAuditLoading(true);
    setAuditLoadingMore(false);
    setAuditError('');
    setAuditHasMore(false);
    setAuditLogs([]);

    const loadRequestedRange = async () => {
      const baseRange = resolveAuditRange(auditRangeMode, auditSelectedDate);
      let effectiveStart = baseRange.startMs;
      let label = baseRange.label;
      let cloudLogs = await fetchProjectAuditLogsRangeFromCloud(selectedPid, {
        startMs: baseRange.startMs,
        endMs: baseRange.endMs,
        maxItems: AUDIT_PAGE_SIZE,
      });

      // Default view favors "today", but an unusually quiet day should still be useful.
      // Expand backwards without rereading today's documents: today -> 7 days -> 30 days.
      if (auditRangeMode === 'today' && cloudLogs.length < AUDIT_AUTO_MIN_ITEMS && cloudLogs.length < AUDIT_PAGE_SIZE) {
        const sevenDayStart = shiftLocalDays(baseRange.startMs, -6);
        const olderWeek = await fetchProjectAuditLogsRangeFromCloud(selectedPid, {
          startMs: sevenDayStart,
          endMs: baseRange.startMs,
          maxItems: AUDIT_PAGE_SIZE - cloudLogs.length,
        });
        cloudLogs = [...cloudLogs, ...olderWeek];
        effectiveStart = sevenDayStart;
        label = 'Hôm nay · tự mở rộng 7 ngày';

        if (cloudLogs.length < AUDIT_AUTO_MIN_ITEMS && cloudLogs.length < AUDIT_PAGE_SIZE) {
          const thirtyDayStart = shiftLocalDays(baseRange.startMs, -29);
          const olderMonth = await fetchProjectAuditLogsRangeFromCloud(selectedPid, {
            startMs: thirtyDayStart,
            endMs: sevenDayStart,
            maxItems: AUDIT_PAGE_SIZE - cloudLogs.length,
          });
          cloudLogs = [...cloudLogs, ...olderMonth];
          effectiveStart = thirtyDayStart;
          label = 'Hôm nay · tự mở rộng 30 ngày';
        }
      }

      if (cancelled) return;
      const normalized = normalizeAuditCloudLogs(cloudLogs);
      const unique = Array.from(new Map(normalized.map((log: any) => [String(log.id || `${log.timestamp}-${log.action}`), log])).values())
        .sort((a: any, b: any) => Number(b.timestamp || 0) - Number(a.timestamp || 0)) as AuditLogEntry[];
      setAuditLogs(unique);
      setAuditLoadedRange({ projectId:selectedPid, startMs: effectiveStart, endMs: baseRange.endMs, label });
      setAuditHasMore(unique.length >= AUDIT_PAGE_SIZE);
    };

    void loadRequestedRange().catch((err: any) => {
      if (cancelled) return;
      console.warn('Security audit history load warning:', err);
      setAuditError(String(err?.message || err || 'Không tải được nhật ký Cloud.'));
      setAuditLogs([]);
      setAuditLoadedRange(null);
    }).finally(() => {
      if (!cancelled) setAuditLoading(false);
    });

    return () => { cancelled = true; };
  }, [isOpen, activeTab, selectedPid, canReadAudit, auditRangeMode, auditSelectedDate]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'rbac' || !selectedPid) {
      setProjectPresence([]);
      return;
    }
    const unsubscribe = subscribeProjectPresenceRealtime(selectedPid, (items) => {
      setProjectPresence(items);
      setPresenceNow(Date.now());
    });
    const freshnessTimer = window.setInterval(() => setPresenceNow(Date.now()), 30_000);
    return () => {
      unsubscribe();
      window.clearInterval(freshnessTimer);
    };
  }, [isOpen, activeTab, selectedPid]);

  useEffect(() => {
    setMemberContacts({});
    setContactDrafts({});
    if (!isOpen || !selectedPid || !canReadMemberContacts) return;
    return subscribeProjectMemberContactsRealtime(selectedPid, (contacts) => {
      if (selectedPidRef.current !== selectedPid) return;
      const next: Record<string, ProjectMemberContact> = {};
      contacts.forEach((contact) => {
        const email = String(contact.email || '').trim().toLowerCase();
        if (email) next[email] = contact;
      });
      setMemberContacts(next);
    }, (error: any) => {
      if (String(error?.code || '').toLowerCase().includes('permission')) return;
      console.warn('Member contact realtime warning:', error);
    });
  }, [isOpen, selectedPid, canReadMemberContacts]);

  useEffect(() => {
    let cancelled = false;
    setSharedMemberContacts({});
    if (!isOpen || !canReadMemberContacts) return () => { cancelled = true; };
    const projectIds = projects.map((project) => project.id).filter(Boolean);
    void fetchAccessibleMemberContactDirectory(projectIds).then((contacts) => {
      if (cancelled) return;
      const next: Record<string, ProjectMemberContact> = {};
      contacts.forEach((contact) => {
        const email = String(contact.email || '').trim().toLowerCase();
        if (email) next[email] = contact;
      });
      setSharedMemberContacts(next);
    });
    return () => { cancelled = true; };
  }, [isOpen, canReadMemberContacts, selectedPid, projects]);

  const getEffectiveMemberContact = (email: string): ProjectMemberContact | undefined => {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const local = memberContacts[normalizedEmail];
    const shared = sharedMemberContacts[normalizedEmail];
    if (!local) return shared;
    if (!shared) return local;
    return Number(shared.updatedAt || 0) > Number(local.updatedAt || 0) ? shared : local;
  };

  if (!isOpen) return null;

  const handleSavePin = async () => {
    setPinMsg(null);

    if (pinConfig.enabled && pinConfig.pinHash) {
      // Must verify existing PIN first if changing
      if (!currentPinInput) {
        setPinMsg({ type: 'error', text: 'Vui lòng nhập mã PIN hiện tại để thay đổi.' });
        return;
      }
      const isMatch = await verifyPin(currentPinInput, pinConfig.pinHash, pinConfig.pinSalt || '');
      if (!isMatch) {
        setPinMsg({ type: 'error', text: 'Mã PIN hiện tại không chính xác!' });
        return;
      }
    }

    if (newPin.length < 4 || newPin.length > 6 || !/^\d+$/.test(newPin)) {
      setPinMsg({ type: 'error', text: 'Mã PIN mới phải từ 4 đến 6 chữ số (chỉ gồm số 0-9).' });
      return;
    }

    if (newPin !== confirmPin) {
      setPinMsg({ type: 'error', text: 'Mã PIN xác nhận không trùng khớp.' });
      return;
    }

    try {
      const { hash, salt } = await hashPin(newPin);
      const currentUser = getCurrentFirebaseUser();
      const updated = {
        ...pinConfig,
        enabled: true,
        pinHash: hash,
        pinSalt: salt,
        pinOwnerUid: currentUser?.uid || pinConfig.pinOwnerUid,
        pinOwnerEmail: currentUser?.email || pinConfig.pinOwnerEmail
      };
      savePinLockConfig(updated);
      setPinConfig(updated);
      setNewPin('');
      setConfirmPin('');
      setCurrentPinInput('');
      logAuditAction('SECURITY_CONFIG_CHANGE', 'Đã thiết lập hoặc đổi mã PIN ứng dụng');
      setPinMsg({ type: 'success', text: '🎉 Thiết lập mã PIN bảo mật thành công!' });
    } catch (err: any) {
      setPinMsg({ type: 'error', text: 'Lỗi khi lưu mã PIN: ' + (err?.message || err) });
    }
  };

  const handleDisablePin = async () => {
    if (!currentPinInput) {
      setPinMsg({ type: 'error', text: 'Vui lòng nhập mã PIN hiện tại để tắt bảo vệ.' });
      return;
    }
    const isMatch = await verifyPin(currentPinInput, pinConfig.pinHash || '', pinConfig.pinSalt || '');
    if (!isMatch) {
      setPinMsg({ type: 'error', text: 'Mã PIN hiện tại không đúng.' });
      return;
    }

    const updated = {
      ...pinConfig,
      enabled: false,
      pinHash: undefined,
      pinSalt: undefined,
      pinOwnerUid: undefined,
      pinOwnerEmail: undefined
    };
    savePinLockConfig(updated);
    setPinConfig(updated);
    setCurrentPinInput('');
    logAuditAction('SECURITY_CONFIG_CHANGE', 'Đã tắt khóa mã PIN ứng dụng');
    setPinMsg({ type: 'success', text: 'Đã tắt chức năng khóa PIN thành công.' });
  };

  const handleAutoLockChange = (minutes: number) => {
    const updated = { ...pinConfig, autoLockMinutes: minutes };
    savePinLockConfig(updated);
    setPinConfig(updated);
  };

  const handleLockOnBgChange = (val: boolean) => {
    const updated = { ...pinConfig, lockOnBackground: val };
    savePinLockConfig(updated);
    setPinConfig(updated);
  };

  const handleResetPinWithGoogleInModal = async () => {
    if (typeof window !== 'undefined' && !window.navigator.onLine) {
      setPinMsg({ type: 'error', text: 'Cần kết nối Internet để xác minh tài khoản và đặt lại mã PIN.' });
      return;
    }

    try {
      setPinMsg(null);
      const user = await signInWithGoogle();
      if (user && user.email) {
        try {
          const { saveUserProfileToCloud } = await import('../lib/firebase');
          await saveUserProfileToCloud(user);
        } catch (_) {}

        if (pinConfig.pinOwnerUid && pinConfig.pinOwnerUid !== user.uid) {
          setPinMsg({ type: 'error', text: 'Tài khoản này không có quyền đặt lại mã PIN.' });
          return;
        }

        if (newPin && newPin.length >= 4 && newPin.length <= 6 && /^\d+$/.test(newPin)) {
          if (newPin !== confirmPin) {
            setPinMsg({ type: 'error', text: 'Mã PIN xác nhận không trùng khớp.' });
            return;
          }
          const { hash, salt } = await hashPin(newPin);
          const updated = {
            ...pinConfig,
            enabled: true,
            pinHash: hash,
            pinSalt: salt,
            pinOwnerUid: user.uid,
            pinOwnerEmail: user.email
          };
          savePinLockConfig(updated);
          setPinConfig(updated);
          setNewPin('');
          setConfirmPin('');
          setCurrentPinInput('');
          logAuditAction('SECURITY_CONFIG_CHANGE', `Đã đặt lại PIN mới thành công qua xác thực Google Auth (${user.email})`);
          setPinMsg({ type: 'success', text: `Đã xác minh tài khoản Google (${user.email}) và đặt mã PIN mới thành công.` });
        } else {
          const updated = {
            ...pinConfig,
            enabled: false,
            pinHash: undefined,
            pinSalt: undefined,
            pinOwnerUid: undefined,
            pinOwnerEmail: undefined
          };
          savePinLockConfig(updated);
          setPinConfig(updated);
          setCurrentPinInput('');
          logAuditAction('SECURITY_CONFIG_CHANGE', `Đã đặt lại/xóa mã PIN qua xác thực Google Auth (${user.email})`);
          setPinMsg({ type: 'success', text: `Đã xác minh tài khoản Google (${user.email}). PIN cũ đã được xóa; bạn có thể nhập PIN mới và bấm “Lưu Mã PIN”.` });
        }
      } else {
        setPinMsg({ type: 'error', text: 'Đăng nhập Google thất bại hoặc bị hủy.' });
      }
    } catch (err: any) {
      setPinMsg({ type: 'error', text: 'Lỗi xác thực Google: ' + (err?.message || err) });
    }
  };

  const handleAccountSignIn = async () => {
    if (isAccountBusy) return;
    setIsAccountBusy(true);
    setAccountMsg(null);
    try {
      const user = await signInWithGoogle();
      if (user) {
        setCloudUser(user);
        setAccountMsg({ type: 'success', text: `Đã đăng nhập ${user.email || 'tài khoản Google/Firebase'}.` });
        await refreshCloudStatus(selectedPid);
      }
    } catch (err: any) {
      setAccountMsg({ type: 'error', text: `Không đăng nhập được Google/Firebase: ${err?.message || err}` });
    } finally {
      setIsAccountBusy(false);
    }
  };

  const handleAccountSignOut = async () => {
    if (isAccountBusy) return;
    setIsAccountBusy(true);
    setAccountMsg(null);
    try {
      if (signOutBlocked) {
        setAccountMsg({ type: 'error', text: 'Vui lòng đợi đồng bộ hoàn tất và kết nối mạng trước khi đổi tài khoản.' });
        return;
      }
      if (onSafeAccountSignOut) await onSafeAccountSignOut();
      else await signOutFirebaseAccount();
      // A canceled sign-out confirmation must never clear the still-authenticated user.
      const remaining = getCurrentFirebaseUser();
      if (remaining) {
        setCloudUser(remaining);
        setAccountMsg(null);
      } else {
        setCloudUser(null);
        setCloudRoleInfo(null);
        setOwnerRecoverySnapshot(null);
        setRoleState('VIEWER');
        setCurrentUserRole('VIEWER');
        setAccountMsg({ type: 'success', text: 'Đã đăng xuất tài khoản Google/Firebase.' });
      }
    } catch (err: any) {
      setAccountMsg({ type: 'error', text: `Không đăng xuất được: ${err?.message || err}` });
    } finally {
      setIsAccountBusy(false);
    }
  };

  const handleClaimOwnership = async () => {
    if (!selectedPid || !canAttemptOwnerRecovery || isClaiming) return;
    let u = getCurrentFirebaseUser();
    if (!u) {
      try {
        u = await signInWithGoogle();
        if (!u) return;
        setCloudUser(u);
      } catch (e: any) {
        setClaimMsg({ type: 'error', text: 'Lỗi đăng nhập Google: ' + (e?.message || e) });
        return;
      }
    }
    if (!u) {
      setClaimMsg({ type: 'error', text: 'Vui lòng đăng nhập tài khoản Google để thực hiện.' });
      return;
    }
    setIsClaiming(true);
    setClaimMsg(null);
    try {
      const res = await claimProjectOwnership(selectedPid, u, getSelectedProjectName(selectedPid));
      if (res.success) {
        setClaimMsg({ type: 'success', text: res.message });
        await refreshCloudStatus(selectedPid);
        const ownerDescription = `Khôi phục/xác nhận quyền Chủ sở hữu dự án bởi ${u.email}`;
        logAuditAction('SECURITY_CONFIG_CHANGE', ownerDescription);
        void saveProjectAuditLog(selectedPid, {
          action: 'SECURITY_CONFIG_CHANGE',
          module: 'security',
          recordId: selectedPid,
          description: ownerDescription,
          details: ownerDescription,
          actorRole: currentRole,
        }).catch((err) => console.warn('Cloud owner audit warning:', err));
      } else {
        setClaimMsg({ type: 'error', text: res.message });
      }
    } catch (err: any) {
      setClaimMsg({ type: 'error', text: 'Lỗi: ' + (err?.message || err) });
    } finally {
      setIsClaiming(false);
    }
  };

  const handleVerifyAdminWithGoogle = async () => {
    try {
      setAdminPinError('');
      const user = await signInWithGoogle();
      if (user && user.email) {
        setAdminPinPrompt(false);
        setAdminPinInput('');
        setAdminPinError('');
        await refreshCloudStatus(selectedPid);
        alert(`Đã xác minh tài khoản Google (${user.email}). Quyền sử dụng được áp dụng theo phân quyền của dự án.`);
      } else {
        setAdminPinError('Xác thực Google thất bại.');
      }
    } catch (err: any) {
      setAdminPinError('Lỗi xác thực Google: ' + (err?.message || err));
    }
  };

  const handleChangeRole = async (role: UserRole) => {
    alert('⚠️ Phân quyền vai trò người dùng được quản lý bởi Quản trị viên dự án và được đồng bộ từ Cloud. Bạn không thể tự thay đổi vai trò cá nhân.');
  };

  const handleVerifyAdminPin = async () => {
    if (!adminPinInput) {
      setAdminPinError('Vui lòng nhập mã PIN bảo mật.');
      return;
    }
    const isMatch = await verifyPin(adminPinInput, pinConfig.pinHash || '', pinConfig.pinSalt || '');
    if (!isMatch) {
      setAdminPinError('Mã PIN không chính xác.');
      return;
    }

    setAdminPinPrompt(false);
    setAdminPinInput('');
    setAdminPinError('');
    alert('Mã PIN hợp lệ!');
  };

  const countAdmins = (members: ProjectMember[]) => new Set(
    members
      .filter((m) => m?.active !== false && m?.role === 'ADMIN')
      .map((m) => String(m?.email || '').trim().toLowerCase())
      .filter(Boolean)
  ).size;

  const getSelectedProjectName = (projectId: string) =>
    projects.find(p => p.id === projectId)?.name || projectId || 'Dự án';

  const ensureCloudAdminForMemberWrite = async (projectId: string) => {
    let u = getCurrentFirebaseUser();
    if (!u) {
      u = await signInWithGoogle();
      if (!u) {
        throw new Error('Cần đăng nhập Google bằng tài khoản ADMIN/chủ sở hữu để đồng bộ phân quyền Cloud.');
      }
      setCloudUser(u);
    }

    const info = await fetchProjectUserRoleFromCloud(projectId, u);
    if (info.allowed && info.role === 'ADMIN') {
      setCloudRoleInfo(info);
      return u;
    }

    const claimResult = await claimProjectOwnership(projectId, u, getSelectedProjectName(projectId));
    if (!claimResult.success) {
      throw new Error(claimResult.message || 'Tài khoản hiện tại không có quyền ADMIN trên Cloud của dự án này.');
    }

    const refreshedInfo = await fetchProjectUserRoleFromCloud(projectId, u);
    setCloudRoleInfo(refreshedInfo);
    if (!refreshedInfo.allowed || refreshedInfo.role !== 'ADMIN') {
      throw new Error('Đã khôi phục chủ sở hữu nhưng chưa xác nhận được quyền ADMIN trên Cloud. Hãy thử đồng bộ lại.');
    }

    return u;
  };

  const handleAddMemberSafe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageProjectMembers) { setMemberMsg({ type: 'error', text: 'Chỉ ADMIN được quản lý thành viên dự án.' }); return; }
    if (isSavingMember) return;

    const pidAtSubmit = selectedPid;
    const email = newMemberEmail.trim().toLowerCase();
    if (!email) {
      setMemberMsg({ type: 'error', text: 'Vui lòng nhập email thành viên.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setMemberMsg({ type: 'error', text: 'Email thành viên không hợp lệ.' });
      return;
    }

    const existingMembers = (await fetchProjectMembersFromCloud(pidAtSubmit)).filter((m: any) => m?.email && m?.active !== false);
    const existingMember = existingMembers.find((m: any) => String(m.email).toLowerCase() === email);
    if (existingMember?.role === 'ADMIN' && newMemberRole !== 'ADMIN' && countAdmins(existingMembers) <= 1) {
      setMemberMsg({ type: 'error', text: 'Không thể hạ quyền ADMIN cuối cùng của dự án. Hãy thêm/chuyển một ADMIN khác trước.' });
      return;
    }

    if (existingMember && existingMember.role !== newMemberRole) {
      const confirmed = await confirmAsync(
        `Xác nhận thay đổi quyền thành viên?\n\nDự án: ${getSelectedProjectName(pidAtSubmit)}\nTài khoản: ${email}\nQuyền cũ: ${existingMember.role}\nQuyền mới: ${newMemberRole}`
      );
      if (!confirmed) return;
    }

    const assignedAt = Date.now();
    setIsSavingMember(true);
    setMemberMsg(null);

    try {
      await ensureCloudAdminForMemberWrite(pidAtSubmit);

      const { saveProjectMemberToCloud } = await import('../lib/firebase');
      await saveProjectMemberToCloud(pidAtSubmit, { email, role: newMemberRole, assignedAt });

      if (selectedPidRef.current === pidAtSubmit) {
        setProjectMembers((await fetchProjectMembersFromCloud(pidAtSubmit)).filter((m: any) => m?.email && m?.active !== false));
        setNewMemberEmail('');
        setMemberMsg({ type: 'success', text: `Đã lưu quyền ${newMemberRole} cho ${email}.` });
        await refreshCloudStatus(pidAtSubmit);
      }
      const roleDescription = `${existingMember ? 'Đổi' : 'Gán'} quyền ${newMemberRole} cho ${email}`;
      logAuditAction('ROLE_CHANGE', roleDescription);
      void saveProjectAuditLog(pidAtSubmit, {
        action: 'ROLE_CHANGE',
        module: 'security',
        recordId: email,
        description: roleDescription,
        details: roleDescription,
        actorRole: currentRole,
      }).catch((err) => console.warn('Cloud role audit warning:', err));
    } catch (err: any) {
      if (selectedPidRef.current === pidAtSubmit) {
        setMemberMsg({
          type: 'error',
          text: `Chưa thay đổi quyền trên Cloud: ${err?.message || err}`
        });
      }
    } finally {
      if (selectedPidRef.current === pidAtSubmit) {
        setIsSavingMember(false);
      }
    }
  };

  const handleRemoveMemberSafe = async (email: string) => {
    if (!canManageProjectMembers) { setMemberMsg({ type: 'error', text: 'Chỉ ADMIN được quản lý thành viên dự án.' }); return; }
    const pidAtSubmit = selectedPid;
    const existingMembers = (await fetchProjectMembersFromCloud(pidAtSubmit)).filter((m: any) => m?.email && m?.active !== false);
    const targetMember = existingMembers.find((m: any) => String(m.email).toLowerCase() === email.toLowerCase());
    if (targetMember?.role === 'ADMIN' && countAdmins(existingMembers) <= 1) {
      setMemberMsg({ type: 'error', text: 'Không thể xóa ADMIN cuối cùng của dự án. Hãy thêm hoặc chuyển một ADMIN khác trước.' });
      return;
    }

    if (await confirmAsync(
      `Xác nhận thu hồi quyền truy cập?\n\nDự án: ${getSelectedProjectName(pidAtSubmit)}\nTài khoản: ${email}\nQuyền hiện tại: ${targetMember?.role || 'VIEWER'}\n\nThao tác này sẽ thu hồi mọi UID/email alias của cùng tài khoản.`
    )) {
      setIsSavingMember(true);
      setMemberMsg(null);
      try {
        await ensureCloudAdminForMemberWrite(pidAtSubmit);
        const { removeProjectMemberFromCloud } = await import('../lib/firebase');
        await removeProjectMemberFromCloud(pidAtSubmit, email);

        if (selectedPidRef.current === pidAtSubmit) {
          setProjectMembers((await fetchProjectMembersFromCloud(pidAtSubmit)).filter((m: any) => m?.email && m?.active !== false));
          setMemberMsg({ type: 'success', text: `Đã xóa quyền của ${email}.` });
          await refreshCloudStatus(pidAtSubmit);
        }
        const revokeDescription = `Thu hồi quyền truy cập của ${email}`;
        logAuditAction('ROLE_CHANGE', revokeDescription);
        void saveProjectAuditLog(pidAtSubmit, {
          action: 'ROLE_CHANGE',
          module: 'security',
          recordId: email,
          description: revokeDescription,
          details: revokeDescription,
          actorRole: currentRole,
        }).catch((err) => console.warn('Cloud revoke-role audit warning:', err));
      } catch (err: any) {
        if (selectedPidRef.current === pidAtSubmit) {
          setMemberMsg({
            type: 'error',
            text: `Chưa thu hồi quyền trên Cloud: ${err?.message || err}`
          });
        }
      } finally {
        if (selectedPidRef.current === pidAtSubmit) {
          setIsSavingMember(false);
        }
      }
    }
  };

  const handleSaveMemberContact = async (email: string, explicitPhone?: string) => {
    if (!canManageProjectMembers) {
      setMemberMsg({ type: 'error', text: 'Chỉ ADMIN/Owner được cập nhật số điện thoại thành viên.' });
      return;
    }
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!normalizedEmail) return;
    setSavingContactEmail(normalizedEmail);
    setMemberMsg(null);
    try {
      await ensureCloudAdminForMemberWrite(selectedPid);
      const current = getEffectiveMemberContact(normalizedEmail);
      const member = projectMembers.find((item: any) => String(item?.email || '').trim().toLowerCase() === normalizedEmail);
      const phone = String(explicitPhone ?? contactDrafts[normalizedEmail] ?? current?.phone ?? '').trim();
      await saveProjectMemberContactToCloud(selectedPid, {
        email: normalizedEmail,
        phone,
        displayName: String(member?.displayName || current?.displayName || '').trim(),
      });
      setMemberContacts((prev) => ({
        ...prev,
        [normalizedEmail]: {
          email: normalizedEmail, projectId: selectedPid, phone: phone || undefined,
          displayName: String(member?.displayName || current?.displayName || '').trim() || undefined,
        },
      }));
      setSharedMemberContacts((prev) => ({
        ...prev,
        [normalizedEmail]: {
          email: normalizedEmail, projectId: selectedPid, phone: phone || undefined,
          displayName: String(member?.displayName || current?.displayName || '').trim() || undefined,
          updatedAt: Date.now(),
        },
      }));
      setContactDrafts((prev) => ({ ...prev, [normalizedEmail]: phone }));
      setEditingContactEmail('');
      setMemberMsg({ type: 'success', text: phone ? `Đã lưu số liên hệ dùng chung theo email ${normalizedEmail}.` : `Đã xóa số liên hệ của ${normalizedEmail}.` });
      const contactDescription = `Cập nhật danh bạ liên hệ thành viên ${normalizedEmail}`;
      logAuditAction('SECURITY_CONFIG_CHANGE', contactDescription);
      void saveProjectAuditLog(selectedPid, {
        action: 'SECURITY_CONFIG_CHANGE',
        module: 'security',
        recordId: normalizedEmail,
        description: contactDescription,
        details: contactDescription,
        actorRole: currentRole,
      }).catch((err) => console.warn('Cloud contact audit warning:', err));
    } catch (err: any) {
      setMemberMsg({ type: 'error', text: `Không lưu được số liên hệ: ${err?.message || err}` });
    } finally {
      setSavingContactEmail('');
    }
  };

  const handleExportLogsSafe = async () => {
    const json = JSON.stringify(auditLogs, null, 2);
    await saveTextFile(json, `Nhat_Ky_Bao_Mat_${toLocalDateInputValue(new Date())}.json`, 'application/json;charset=utf-8');
  };

  const handleClearLogs = () => {
    if (!canManageSecuritySettings) return;
    if (confirm('Chỉ xóa bộ nhớ đệm nhật ký trên thiết bị này? Nhật ký Cloud của dự án vẫn được giữ nguyên và không thể xóa từ ứng dụng.')) {
      clearAuditLogs();
      // Cloud activityLogs are append-only and are loaded on demand by date/range.
    }
  };

  const handleRemotePinReset = async (email: string) => {
    if (!isCompanySuperAdmin) return;
    const ok = await confirmAsync(`Reset PIN từ xa cho ${email}?

PIN cũ sẽ bị vô hiệu khi thiết bị trực tuyến. Người dùng sẽ phải đăng nhập Google lại trước khi tiếp tục.`);
    if (!ok) return;
    setMemberMsg(null);
    try {
      const { requestProjectMemberPinReset } = await import('../lib/firebase');
      const epoch = await requestProjectMemberPinReset(selectedPid, email);
      setMemberMsg({ type: 'success', text: `Đã gửi lệnh reset PIN từ xa cho ${email} (${formatDateTime(epoch)}).` });
    } catch (err: any) {
      setMemberMsg({ type: 'error', text: `Không reset được PIN: ${err?.message || err}` });
    }
  };

  const handleExportLogs = () => {
    void handleExportLogsSafe();
  };

  const handleLoadMoreAudit = async () => {
    if (!auditLoadedRange || auditLoading || auditLoadingMore || !selectedPid || auditLogs.length === 0) return;
    const oldestTimestamp = Math.min(...auditLogs.map((log) => Number(log.timestamp || 0)).filter((value) => value > 0));
    if (!Number.isFinite(oldestTimestamp) || oldestTimestamp <= auditLoadedRange.startMs) {
      setAuditHasMore(false);
      return;
    }
    setAuditLoadingMore(true);
    setAuditError('');
    try {
      const olderCloudLogs = await fetchProjectAuditLogsRangeFromCloud(selectedPid, {
        startMs: auditLoadedRange.startMs,
        endMs: auditLoadedRange.endMs,
        beforeMs: oldestTimestamp,
        maxItems: AUDIT_PAGE_SIZE,
      });
      const older = normalizeAuditCloudLogs(olderCloudLogs);
      const merged = Array.from(new Map([...auditLogs, ...older].map((log: any) => [String(log.id || `${log.timestamp}-${log.action}`), log])).values())
        .sort((a: any, b: any) => Number(b.timestamp || 0) - Number(a.timestamp || 0)) as AuditLogEntry[];
      setAuditLogs(merged);
      setAuditHasMore(older.length >= AUDIT_PAGE_SIZE && merged.length > auditLogs.length);
    } catch (err: any) {
      console.warn('Security audit history pagination warning:', err);
      setAuditError(String(err?.message || err || 'Không tải thêm được nhật ký Cloud.'));
    } finally {
      setAuditLoadingMore(false);
    }
  };

  const sortedProjectMembers = [...projectMembers].sort((a, b) => {
    let comparison = 0;
    if (memberSortBy === 'role') {
      comparison = String(a?.role || '').localeCompare(String(b?.role || ''), 'vi', { sensitivity: 'base' });
    } else if (memberSortBy === 'assignedAt') {
      comparison = new Date(a?.assignedAt || 0).getTime() - new Date(b?.assignedAt || 0).getTime();
    } else {
      comparison = String(a?.email || '').localeCompare(String(b?.email || ''), 'vi', { numeric: true, sensitivity: 'base' });
    }
    return memberSortOrder === 'asc' ? comparison : -comparison;
  });

  const presenceLastSeenMs = (entry?: ProjectPresenceEntry) => {
    if (!entry) return 0;
    const rawLastSeen = entry.lastSeen as any;
    const serverSeen = Number(rawLastSeen?.toMillis?.() || (Number(rawLastSeen?.seconds || 0) * 1000) || 0);
    // Client clocks can run ahead. Prefer Firestore serverTimestamp and never
    // classify a future clock as online. Older records get a bounded fallback.
    const fallback = Math.max(Number(entry.clientLastSeen || 0), Number(entry.updatedAt || 0));
    const seen = serverSeen > 0 ? serverSeen : fallback;
    return Number.isFinite(seen) && seen > 0 && seen <= presenceNow + 60_000 ? seen : 0;
  };
  const presenceIsActive = (entry?: ProjectPresenceEntry) => {
    const seen = presenceLastSeenMs(entry);
    return Boolean(entry?.serverSnapshotVerified && seen > 0 && seen <= presenceNow && presenceNow - seen <= 120_000);
  };
  const presenceExactTime = (seen: number) => new Date(seen).toLocaleString('vi-VN', {
    hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', hour12: false,
  });
  const presenceModuleLabel = (module?: string) => {
    const map: Record<string, string> = {
      warehouse: 'Kho vật tư',
      volume: 'Khối lượng',
      floorplan: 'Mặt bằng / Defect',
      checklist: 'Checklist',
      crew: 'Quân số',
      chat: 'Trao đổi',
      ai: 'HNL AI',
      config: 'Cài đặt',
      superadmin: 'Quản trị hệ thống',
    };
    return map[String(module || '')] || 'Ứng dụng';
  };
  const presenceClientLabel = (entry?: ProjectPresenceEntry) => {
    if (!entry) return '';
    if (entry.clientType === 'DESKTOP') return 'Windows EXE';
    if (entry.clientType === 'APK') return 'Android';
    if (entry.clientType === 'WEB') return entry.browser && entry.browser !== 'Unknown' ? entry.browser : 'Trình duyệt';
    return entry.platform || 'Thiết bị';
  };
  const presenceByEmail = new Map<string, ProjectPresenceEntry>(
    projectPresence
      .filter((entry) => entry?.email)
      .map((entry): [string, ProjectPresenceEntry] => [String(entry.email).trim().toLowerCase(), entry])
  );
  const projectMemberEmails = new Set(projectMembers.map((member) => String(member?.email || '').trim().toLowerCase()).filter(Boolean));
  const activePresenceCount = projectPresence.filter((entry) => {
    const email = String(entry?.email || '').trim().toLowerCase();
    return projectMemberEmails.has(email) && presenceIsActive(entry);
  }).length;
  // Zalo-style relative label is only presentation: Cloud-confirmed presence
  // and the 120-second activity window remain the authoritative online signal.
  const presenceRecencyLabel = (entry?: ProjectPresenceEntry) => {
    const seen = presenceLastSeenMs(entry);
    if (!seen) return 'Chưa ghi nhận truy cập';
    if (presenceIsActive(entry)) return 'Đang truy cập';
    if (seen > presenceNow) return 'Đang xác minh thời gian truy cập';
    const elapsed = Math.max(0, presenceNow - seen);
    if (elapsed < 5 * 60_000) return 'Vừa truy cập';
    if (elapsed < 60 * 60_000) return `Truy cập ${Math.max(1, Math.floor(elapsed / 60_000))} phút trước`;
    // Check calendar day before the hour bucket: yesterday at 23:00 should
    // still be "Truy cập hôm qua" if the user opens this at 07:00.
    // Use local calendar days, not elapsed 24h buckets (DST-safe).
    const nowDate = new Date(presenceNow);
    const lastDate = new Date(seen);
    const nowDay = Date.UTC(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
    const lastDay = Date.UTC(lastDate.getFullYear(), lastDate.getMonth(), lastDate.getDate());
    const days = Math.max(0, Math.round((nowDay - lastDay) / 86_400_000));
    if (days === 1) return `Truy cập hôm qua lúc ${lastDate.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
    if (days === 0 && elapsed < 24 * 60 * 60_000) return `Truy cập ${Math.floor(elapsed / 3_600_000)} giờ trước`;
    if (days < 7) return `Truy cập ${days} ngày trước`;
    return 'Truy cập lần cuối';
  };

  const auditModuleLabels: Record<string, string> = {
    rooms: 'Căn / tiến độ',
    inventory: 'Kho vật tư',
    defects: 'Defect',
    work_volumes: 'Khối lượng',
    floor_plans: 'Mặt bằng',
    checklist: 'Checklist',
    crew_records: 'Quân số',
    teams: 'Đội thi công',
    material_norms: 'Định mức vật tư',
    photos: 'Hình ảnh',
    security: 'Bảo mật & phân quyền',
    'system-ui': 'Giao diện hệ thống',
    autosave: 'Đồng bộ nền',
    chat: 'Trao đổi',
    project: 'Dự án',
  };
  const auditActionLabels: Record<string, string> = {
    CREATE: 'Thêm mới',
    UPDATE: 'Cập nhật',
    DELETE: 'Xóa',
    DATA_CHANGE: 'Cập nhật dữ liệu',
    PHOTO_CHANGE: 'Thay đổi hình ảnh',
    SECURITY_CONFIG_CHANGE: 'Thay đổi bảo mật / phân quyền',
    BATCH_UPDATE: 'Đồng bộ nhiều thay đổi',
    ROLE_CHANGE: 'Thay đổi quyền',
    MEMBER_ADD: 'Thêm thành viên',
    MEMBER_UPDATE: 'Cập nhật thành viên',
    MEMBER_REMOVE: 'Thu hồi thành viên',
    PROJECT_INVITE: 'Mời vào dự án',
    BACKUP: 'Sao lưu',
    RESTORE: 'Khôi phục dữ liệu',
    SYNC: 'Đồng bộ',
  };
  const auditFieldLabels: Record<string, string> = {
    id: 'Mã bản ghi',
    date: 'Ngày',
    teamId: 'Đội thi công',
    teamName: 'Tên đội',
    leaderName: 'Đội trưởng',
    workerCount: 'Tổng quân số',
    morningCount: 'Quân số buổi sáng',
    afternoonCount: 'Quân số buổi chiều',
    eveningCount: 'Quân số buổi tối',
    workersInside: 'Nhân sự trong công trường',
    workersOutside: 'Nhân sự ngoài công trường',
    floorId: 'Tầng',
    floorIds: 'Các tầng',
    floorName: 'Tên tầng',
    roomId: 'Căn / phòng',
    roomName: 'Tên căn / phòng',
    taskDescription: 'Nội dung công việc',
    floorWorks: 'Công việc theo tầng',
    shift: 'Ca làm việc',
    notes: 'Ghi chú',
    title: 'Tên hạng mục',
    category: 'Hạng mục / nhóm',
    status: 'Trạng thái',
    description: 'Mô tả',
    severity: 'Mức độ',
    assignedTo: 'Người / đội phụ trách',
    createdBy: 'Người tạo',
    dueDate: 'Hạn xử lý',
    completedAt: 'Ngày hoàn thành',
    axisGrid: 'Trục',
    positionDetail: 'Vị trí chi tiết',
    workCategory: 'Hạng mục thi công',
    workCategoryId: 'Hạng mục thi công',
    materialName: 'Tên vật tư',
    materialId: 'Vật tư',
    quantity: 'Số lượng',
    unit: 'Đơn vị',
    location: 'Vị trí / kho',
    handler: 'Người thực hiện',
    type: 'Loại nhập / xuất',
    planned: 'Khối lượng kế hoạch',
    actual: 'Khối lượng thực tế',
    unitPrice: 'Đơn giá',
    frameStatus: 'Trạng thái khung',
    boardStatus: 'Trạng thái tấm',
    inspectionStatus: 'Trạng thái nghiệm thu',
    inspectorName: 'Người nghiệm thu',
    assignedTeam: 'Đội phụ trách',
    targetFrameDate: 'Hạn hoàn thành khung',
    targetBoardDate: 'Hạn hoàn thành tấm',
    imageUrl: 'Ảnh',
    afterImageUrl: 'Ảnh sau xử lý',
    phone: 'Số điện thoại',
    role: 'Vai trò',
    active: 'Đang hoạt động',
  };
  const auditTechnicalFields = new Set([
    'id', 'revision', 'updatedAt', 'createdAt', 'updatedByUid', 'createdByUid',
    'deleted', 'deletedAt', 'deletedByUid', 'deletedBy',
    'updatedByEmail', 'updatedByDeviceId', 'updatedByDeviceName',
    'imageRevision', 'imageCloudRevision', 'imageCloudSyncedAt',
    'imageDisplayRevision', 'imageDisplaySource', 'imageOfflineStale',
    'storageMd5Hash', 'storageEtag', 'storagePath', 'thumbnailPath',
  ]);
  const auditModuleLabel = (module?: string) => {
    const raw = String(module || '').trim();
    return auditModuleLabels[raw] || raw.replace(/[_-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()) || 'Hệ thống';
  };
  const auditActionLabel = (action?: string) => {
    const raw = String(action || '').trim();
    return auditActionLabels[raw.toUpperCase()] || raw.replace(/[_-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()) || 'Hoạt động';
  };
  const auditRoleLabel = (role?: string) => {
    const raw = String(role || '').trim().toUpperCase();
    if (raw === 'SUPER_ADMIN') return 'Super Admin';
    if (raw === 'ADMIN') return 'Quản trị';
    if (raw === 'EDITOR' || raw === 'ENGINEER') return 'Kỹ sư';
    if (raw === 'VIEWER') return 'Chỉ xem';
    return role || '—';
  };
  const auditFieldLabel = (field: string) => auditFieldLabels[field] || field.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, (ch) => ch.toUpperCase());
  const auditFriendlyDetails = (log: AuditLogEntry) => {
    let text = String(log.details || log.action || '').trim();
    if (!text) return auditActionLabel(log.action);
    Object.entries(auditModuleLabels).forEach(([raw, label]) => {
      text = text.split(raw).join(label);
    });
    return text;
  };
  const auditActionSentence = (log: AuditLogEntry) => {
    const moduleLabel = auditModuleLabel(log.module);
    const action = String(log.action || '').trim().toUpperCase();
    if (action === 'CREATE') return `đã thêm ${moduleLabel}`;
    if (action === 'UPDATE' || action === 'DATA_CHANGE') return `đã cập nhật ${moduleLabel}`;
    if (action === 'DELETE') return `đã xóa ${moduleLabel}`;
    if (action === 'PHOTO_CHANGE') return `đã thay đổi hình ảnh ${moduleLabel}`;
    if (action === 'ROLE_CHANGE') return 'đã thay đổi quyền truy cập';
    if (action === 'MEMBER_ADD') return 'đã thêm thành viên';
    if (action === 'MEMBER_UPDATE') return 'đã cập nhật thành viên';
    if (action === 'MEMBER_REMOVE') return 'đã thu hồi thành viên';
    if (action === 'PROJECT_INVITE') return 'đã mời thành viên vào dự án';
    if (action === 'BACKUP') return 'đã sao lưu dữ liệu';
    if (action === 'RESTORE') return 'đã khôi phục dữ liệu';
    if (action === 'SYNC') return 'đã đồng bộ dữ liệu';
    if (action === 'BATCH_UPDATE') return 'đã đồng bộ nhiều thay đổi';
    if (action === 'SECURITY_CONFIG_CHANGE') return 'đã thay đổi bảo mật / phân quyền';
    return `${auditActionLabel(log.action).toLocaleLowerCase('vi')} · ${moduleLabel}`;
  };
  const auditContextSummary = (log: AuditLogEntry) => {
    const anyLog = log as any;
    const snapshots = [anyLog.afterData, anyLog.beforeData].filter((value) => value && typeof value === 'object' && !Array.isArray(value));
    const snapshot = snapshots[0] || {};
    const changed = (anyLog.changedFields || {}) as Record<string, { before?: any; after?: any }>;
    const pickFriendly = (...keys: string[]) => {
      for (const key of keys) {
        const direct = snapshot?.[key];
        if (direct !== undefined && direct !== null && String(direct).trim()) return String(direct);
        const change = changed[key];
        const candidate = change?.after ?? change?.before;
        if (candidate !== undefined && candidate !== null && String(candidate).trim()) return String(candidate);
      }
      return '';
    };
    // Never surface raw relationship IDs in the human summary. If an old log only has
    // roomId/teamId/materialId, the readable change sentence below explains the relation
    // while the raw ID stays available under "Chi tiết kỹ thuật".
    const floor = pickFriendly('floorName');
    const room = pickFriendly('roomName');
    const location = pickFriendly('location', 'positionDetail', 'axisGrid');
    const team = pickFriendly('teamName', 'assignedTeam');
    const material = pickFriendly('materialName');
    const parts = [
      floor,
      room ? `Căn/phòng: ${room}` : '',
      location ? `Vị trí: ${location}` : '',
      team ? `Đội: ${team}` : '',
      material ? `Vật tư: ${material}` : '',
    ].filter(Boolean);
    return parts.join(' · ');
  };
  const auditModules: string[] = Array.from(new Set<string>(auditLogs.map((log) => String(log.module || '').trim()).filter(Boolean))).sort((a, b) => auditModuleLabel(a).localeCompare(auditModuleLabel(b), 'vi'));
  const auditClients = Array.from(new Set(auditLogs.map((log) => String(log.clientType || '').trim()).filter(Boolean))).sort();
  const auditUsers = Array.from(new Map(auditLogs
    .map((log) => {
      const email = String(log.actorEmail || log.userEmail || '').trim().toLowerCase();
      const name = String(log.actorName || log.userName || '').trim();
      return email ? [email, name ? `${name} · ${email}` : email] : null;
    })
    .filter(Boolean) as Array<[string, string]>).entries())
    .sort((a, b) => a[1].localeCompare(b[1], 'vi', { sensitivity: 'base' }));
  const auditSearchTokens = displaySearchTokens(auditQuery);
  const filteredAuditLogs = auditLogs.filter((log) => {
    const logEmail = String(log.actorEmail || log.userEmail || '').trim().toLowerCase();
    if (auditUserFilter !== 'all' && logEmail !== auditUserFilter) return false;
    if (auditModuleFilter !== 'all' && String(log.module || '') !== auditModuleFilter) return false;
    if (auditClientFilter !== 'all' && String(log.clientType || '') !== auditClientFilter) return false;
    if (!auditSearchTokens.length) return true;
    const translatedFields = Object.keys(log.changedFields || {}).map((field) => auditFieldLabel(field));
    const haystack = [
      log.actorName, log.actorEmail, log.action, auditActionLabel(log.action),
      log.details, auditFriendlyDetails(log), log.module, auditModuleLabel(log.module), log.recordId,
      log.deviceName, log.platform, log.browser, log.clientType, auditRoleLabel(log.actorRole), auditContextSummary(log),
      ...translatedFields,
    ];
    return matchesDisplaySearch(auditSearchTokens, ...haystack);
  });
  const latestFilteredAuditTime = canReadAudit && !auditLoading && !auditError &&
    auditLoadedRange?.projectId === selectedPid
    ? summarizeLatestAudit(filteredAuditLogs, selectedPid, Date.now()).latest : 0;
  const sortedAuditLogs = [...filteredAuditLogs].sort((a, b) => {
    let comparison = 0;
    if (auditSortBy === 'action') {
      comparison = String(a.action || '').localeCompare(String(b.action || ''), 'vi', { sensitivity: 'base' });
    } else if (auditSortBy === 'user') {
      comparison = String(a.actorEmail || '').localeCompare(String(b.actorEmail || ''), 'vi', { sensitivity: 'base' });
    } else {
      comparison = Number(a.timestamp || 0) - Number(b.timestamp || 0);
    }
    return auditSortOrder === 'asc' ? comparison : -comparison;
  });

  const auditClientLabel = (log: AuditLogEntry) => {
    if (log.clientType === 'DESKTOP') return 'Ứng dụng Windows';
    if (log.clientType === 'APK') return 'Ứng dụng Android';
    if (log.clientType === 'WEB') {
      const browser = log.browser && log.browser !== 'Unknown' ? log.browser : '';
      const platform = String(log.platform || '').toLowerCase();
      const device = /android|iphone|ipad|mobile/.test(platform) ? 'điện thoại' : 'PC';
      return browser ? `Trình duyệt ${browser} trên ${device}` : `Trình duyệt trên ${device}`;
    }
    return log.platform || log.browser || 'Thiết bị';
  };

  const auditValuePreview = (value: any, field?: string) => {
    if (value === undefined || value === null || value === '') return 'Không có';
    if (typeof value === 'boolean') return value ? 'Có' : 'Không';
    if (field && /imageUrl|afterImageUrl/i.test(field)) return value ? 'Có ảnh' : 'Không có ảnh';
    if (Array.isArray(value)) {
      if (value.length === 0) return 'Không có';
      if (value.every((item) => ['string', 'number', 'boolean'].includes(typeof item))) {
        const text = value.join(', ');
        return text.length > 180 ? `${text.slice(0, 177)}…` : text;
      }
      return `${value.length} mục`;
    }
    if (typeof value === 'string') return value.length > 180 ? `${value.slice(0, 177)}…` : value;
    if (typeof value === 'number') return String(value);
    if (typeof value === 'object') return 'Dữ liệu chi tiết';
    return String(value);
  };

  const auditValueIsEmpty = (value: any) => value === undefined || value === null || value === '';
  const auditSnapshotLabel = (log: AuditLogEntry, side: 'beforeData' | 'afterData', keys: string[]) => {
    const snapshot = (log as any)?.[side];
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return '';
    for (const key of keys) {
      const value = snapshot?.[key];
      if (!auditValueIsEmpty(value)) return String(value);
    }
    return '';
  };
  const auditReadableChange = (log: AuditLogEntry, field: string, change: { before: any; after: any }) => {
    const relations: Record<string, { label: string; nameKeys: string[] }> = {
      roomId: { label: 'căn/phòng', nameKeys: ['roomName'] },
      floorId: { label: 'tầng', nameKeys: ['floorName'] },
      teamId: { label: 'đội phụ trách', nameKeys: ['teamName', 'assignedTeam'] },
      materialId: { label: 'vật tư', nameKeys: ['materialName'] },
      workCategoryId: { label: 'hạng mục thi công', nameKeys: ['workCategory'] },
    };
    const relation = relations[field];
    if (relation) {
      const beforeEmpty = auditValueIsEmpty(change?.before);
      const afterEmpty = auditValueIsEmpty(change?.after);
      const beforeName = auditSnapshotLabel(log, 'beforeData', relation.nameKeys);
      const afterName = auditSnapshotLabel(log, 'afterData', relation.nameKeys);
      if (!beforeEmpty && afterEmpty) {
        return `Đã bỏ liên kết ${relation.label}${beforeName ? ` “${beforeName}”` : ' trước đó'}.`;
      }
      if (beforeEmpty && !afterEmpty) {
        return `Đã gán ${relation.label}${afterName ? ` “${afterName}”` : ''}.`;
      }
      if (!beforeEmpty && !afterEmpty) {
        if (beforeName && afterName && beforeName !== afterName) return `Đã chuyển ${relation.label} từ “${beforeName}” sang “${afterName}”.`;
        return `Đã thay đổi liên kết ${relation.label}.`;
      }
      return `Đã cập nhật liên kết ${relation.label}.`;
    }
    return `${auditValuePreview(change?.before, field)} → ${auditValuePreview(change?.after, field)}`;
  };
  const auditClientShortLabel = (log: AuditLogEntry) => {
    if (log.clientType === 'DESKTOP') return 'Windows';
    if (log.clientType === 'APK') return 'Android';
    if (log.clientType === 'WEB') return 'Web';
    return 'Thiết bị';
  };

  return (
    <div data-hnl-pc-v3-center="security-center" data-hnl-pc-module="security-center" className="fixed inset-0 bg-slate-900/65 backdrop-blur-xs z-[200] flex items-center justify-center p-3 md:p-4 animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-lg lg:max-w-5xl rounded-2xl p-4 md:p-6 shadow-2xl relative border border-slate-100 flex flex-col max-h-[92vh] overflow-hidden">
        
        {/* Header */}
        <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 sm:p-2.5 bg-indigo-600 text-white rounded-xl shadow-md shrink-0">
              <Shield className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-800 leading-tight">
                Trung tâm bảo mật &amp; phân quyền
              </h2>
              <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium">
                Khóa ứng dụng, phân quyền và mã hóa bảo mật
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 bg-slate-100 hover:bg-slate-200 p-1.5 sm:p-2 rounded-full transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Desktop: account + actions in one row; preserve stacked mobile UI. */}
        <div className="shrink-0 lg:flex lg:items-stretch lg:gap-2.5 lg:min-w-0 lg:pt-2.5">
        {/* Google/Firebase account lives in Security Center, not in the global header. */}
        <div className="mt-2.5 lg:mt-0 lg:flex-1 lg:min-w-0 shrink-0 rounded-2xl border border-slate-200 bg-slate-50/80 p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${cloudUser ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'}`}>
                <UserCheck className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-extrabold text-slate-800">Tài khoản Google/Firebase</div>
                <div className={`truncate text-[10px] font-semibold ${cloudUser ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {cloudUser ? `${cloudUser.email || cloudUser.displayName || 'Đã đăng nhập'} · ${auditRoleLabel(currentRole)}` : 'Chưa đăng nhập'}
                </div>
              </div>
            </div>
            {cloudUser ? (
              <button
                type="button"
                disabled={isAccountBusy || signOutBlocked}
                onClick={() => void handleAccountSignOut()}
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-[10px] font-bold text-rose-700 disabled:opacity-50"
              >
                <LogOut className="h-3.5 w-3.5" /> Đăng xuất
              </button>
            ) : (
              <button
                type="button"
                disabled={isAccountBusy}
                onClick={() => void handleAccountSignIn()}
                data-hnl-primary-action="security-sign-in"
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-600 px-3 py-2 text-[10px] font-bold text-white disabled:opacity-50"
              >
                <LogIn className="h-3.5 w-3.5" /> {isAccountBusy ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </button>
            )}
          </div>
          {accountMsg && (
            <div className={`mt-2 rounded-lg border px-2.5 py-2 text-[10px] font-semibold ${accountMsg.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>
              {accountMsg.text}
            </div>
          )}
        </div>

        {/* Tabs */}
        <div data-hnl-security-primary-tabs="true" className={`grid ${entryPoint === 'account' || entryPoint === 'switch' ? (canReadAudit ? 'grid-cols-4' : 'grid-cols-3') : (canReadAudit ? 'grid-cols-3' : 'grid-cols-2')} gap-1 p-1 bg-slate-100 rounded-xl mt-2.5 shrink-0 lg:mt-0 lg:flex lg:items-center lg:flex-nowrap lg:gap-1 lg:self-center lg:py-0.5`}>
          {(entryPoint === 'account' || entryPoint === 'switch') && (
            <button type="button" data-hnl-security-tab="account" onClick={() => setActiveTab('account')}
              className={`py-2 lg:py-1 px-1 lg:px-2 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1 transition-all ${activeTab === 'account' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>
              <UserCheck className="w-3.5 h-3.5 shrink-0" /> Tài khoản
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('pin')}
            className={`py-2 lg:py-1 px-1 sm:px-2 lg:px-2 rounded-lg font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1 transition-all cursor-pointer ${
              activeTab === 'pin'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Khóa PIN</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('rbac')}
            className={`py-2 lg:py-1 px-1 sm:px-2 lg:px-2 rounded-lg font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1 transition-all cursor-pointer ${
              activeTab === 'rbac'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Phân quyền</span>
          </button>

          {canReadAudit && (
            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              className={`py-2 lg:py-1 px-1 sm:px-2 lg:px-2 rounded-lg font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1 transition-all cursor-pointer ${
                activeTab === 'audit'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Nhật ký</span>
            </button>
          )}
        </div>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto pr-1 space-y-4 pt-3 text-xs">

          {/* Account entry is scoped to desktop avatar navigation; mobile layout is unchanged. */}
          {activeTab === 'account' && (
            <div data-hnl-security-account-section={entryPoint === 'switch' ? 'switch' : 'info'} className="space-y-3">
              <div className="rounded-xl border border-blue-200 bg-blue-50/80 p-3 space-y-2">
                <h3 className="font-extrabold text-blue-900 text-sm">{entryPoint === 'switch' ? 'Đăng nhập / Đổi tài khoản' : 'Thông tin tài khoản'}</h3>
                {cloudUser ? (
                  <>
                    <p><span className="font-semibold">Tên:</span> {cloudUser.displayName || 'Chưa thiết lập tên Google'}</p>
                    <p className="break-all"><span className="font-semibold">Email:</span> {cloudUser.email || 'Chưa có email'}</p>
                    <p><span className="font-semibold">Vai trò trong dự án:</span> {auditRoleLabel(currentRole)}</p>
                  </>
                ) : <p>Chưa đăng nhập Google/Firebase.</p>}
              </div>
              {entryPoint === 'switch' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
                  {cloudUser ? (
                    <>
                      <p className="font-semibold text-amber-900">Để đổi tài khoản, hãy đăng xuất tài khoản hiện tại, sau đó chọn Đăng nhập Google bằng tài khoản mới.</p>
                      <button type="button" data-hnl-security-account-switch="true"
                        disabled={isAccountBusy || signOutBlocked}
                        onClick={() => void handleAccountSignOut()}
                        className="rounded-lg bg-rose-600 px-3 py-2 font-bold text-white disabled:opacity-50">
                        Đăng xuất để đổi tài khoản
                      </button>
                      {signOutBlocked && <p className="text-amber-900">Đang ngoại tuyến hoặc còn dữ liệu chờ đồng bộ; chưa thể đổi tài khoản.</p>}
                    </>
                  ) : (
                    <button type="button" data-hnl-security-account-sign-in="true"
                      disabled={isAccountBusy} onClick={() => void handleAccountSignIn()}
                      className="rounded-lg bg-blue-600 px-3 py-2 font-bold text-white disabled:opacity-50">Đăng nhập Google</button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 1: PIN LOCK */}
          {activeTab === 'pin' && (
            <div className="space-y-4">
              {/* Status banner */}
              <div className={`p-3.5 rounded-2xl border flex items-center justify-between ${
                pinConfig.enabled && pinConfig.pinHash
                  ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50/70 border-amber-200 text-amber-900'
              }`}>
                <div className="flex items-center gap-2.5">
                  <div className={`p-2 rounded-xl text-white ${pinConfig.enabled && pinConfig.pinHash ? 'bg-emerald-600' : 'bg-amber-500'}`}>
                    {pinConfig.enabled && pinConfig.pinHash ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                  </div>
                  <div>
                    <h4 className="font-extrabold text-xs">
                      {pinConfig.enabled && pinConfig.pinHash ? 'Khóa Mã PIN Đang BẬT' : 'Khóa Mã PIN Chưa Thiết Lập'}
                    </h4>
                    <p className="text-[10.5px] opacity-80 mt-0.5">
                      {pinConfig.enabled && pinConfig.pinHash
                        ? 'Ứng dụng sẽ tự động khóa khi rời khỏi hoặc sau thời gian chờ.'
                        : 'Bảo vệ dữ liệu công trình trên thiết bị không bị người khác tự ý xem.'}
                    </p>
                  </div>
                </div>

                {pinConfig.enabled && pinConfig.pinHash && (
                  <button
                    type="button"
                    onClick={() => {
                      onLockNow();
                      onClose();
                    }}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[11px] font-bold shrink-0 transition-colors shadow-xs"
                  >
                    Khóa Ngay
                  </button>
                )}
              </div>

              {/* Status notification */}
              {pinMsg && (
                <div className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs ${
                  pinMsg.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}>
                  {pinMsg.type === 'success' ? <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />}
                  <span>{pinMsg.text}</span>
                </div>
              )}

              {/* Set or Change PIN Form */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                <h4 className="font-extrabold text-slate-800 text-xs flex items-center gap-1.5">
                  <Key className="w-4 h-4 text-indigo-600" />
                  <span>{pinConfig.enabled && pinConfig.pinHash ? 'Đổi mã PIN Mới' : 'Thiết lập mã PIN'}</span>
                </h4>

                {pinConfig.enabled && pinConfig.pinHash && (
                  <div>
                    <label className="text-[10.5px] font-bold text-slate-600 block mb-1">
                      Mã PIN hiện tại:
                    </label>
                    <input
                      type={showPinInput ? 'text' : 'password'}
                      maxLength={6}
                      value={currentPinInput}
                      onChange={e => setCurrentPinInput(e.target.value.replace(/\D/g, ''))}
                      placeholder="Nhập mã PIN cũ"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono text-center tracking-widest focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 min-[390px]:grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10.5px] font-bold text-slate-600 block mb-1">
                      Mã PIN mới (4-6 số):
                    </label>
                    <input
                      type={showPinInput ? 'text' : 'password'}
                      maxLength={6}
                      value={newPin}
                      onChange={e => setNewPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="VD: 1234"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono text-center tracking-widest focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="text-[10.5px] font-bold text-slate-600 block mb-1">
                      Xác nhận mã PIN:
                    </label>
                    <input
                      type={showPinInput ? 'text' : 'password'}
                      maxLength={6}
                      value={confirmPin}
                      onChange={e => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="Nhập lại mã PIN"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono text-center tracking-widest focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/60 mt-2">
                  <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-500">
                    <input
                      type="checkbox"
                      checked={showPinInput}
                      onChange={e => setShowPinInput(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>Hiện chữ số khi nhập</span>
                  </label>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={handleResetPinWithGoogleInModal}
                      className="px-3 py-1.5 bg-slate-200/80 hover:bg-slate-300 text-slate-800 rounded-xl font-bold text-[11px] transition-colors flex items-center gap-1 cursor-pointer"
                      title="Đăng nhập lại tài khoản Google để xác minh và tạo PIN mới"
                    >
                      <UserCheck className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Quên PIN? Đặt lại bằng Google</span>
                    </button>

                    {pinConfig.enabled && pinConfig.pinHash && (
                      <button
                        type="button"
                        onClick={handleDisablePin}
                        className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl font-bold text-[11px] transition-colors cursor-pointer"
                      >
                        Tắt Mã PIN
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSavePin}
                      className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-[11px] transition-colors shadow-xs cursor-pointer"
                    >
                      Lưu Mã PIN
                    </button>
                  </div>
                </div>
              </div>

              {/* Auto-Lock Settings */}
              {pinConfig.enabled && pinConfig.pinHash && (
                <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
                  <h4 className="font-extrabold text-slate-800 text-xs flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-indigo-600" />
                    <span>Cài Đặt Tự Động Khóa</span>
                  </h4>

                  <div data-hnl-security-auto-lock-tabs="true" className="grid grid-cols-4 gap-1.5">
                    {[
                      { label: '1 phút', val: 1 },
                      { label: '5 phút', val: 5 },
                      { label: '15 phút', val: 15 },
                      { label: '30 phút', val: 30 }
                    ].map(opt => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => handleAutoLockChange(opt.val)}
                        className={`py-2 px-1 rounded-xl text-[11px] font-bold transition-all ${
                          pinConfig.autoLockMinutes === opt.val
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <label className="flex items-center gap-2 p-2 rounded-xl hover:bg-slate-50 cursor-pointer pt-2">
                    <input
                      type="checkbox"
                      checked={pinConfig.lockOnBackground}
                      onChange={e => handleLockOnBgChange(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                    />
                    <span className="text-[11px] font-semibold text-slate-700">
                      Tự động khóa ngay khi chuyển sang ứng dụng / tab khác
                    </span>
                  </label>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: RBAC */}
          {activeTab === 'rbac' && (
            <div className="space-y-4">
              {/* Admin PIN elevation prompt modal if needed */}
              {adminPinPrompt && (
                <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-2xl space-y-2.5 animate-in fade-in">
                  <div className="flex items-center gap-2 text-amber-900 font-extrabold text-xs">
                    <Lock className="w-4 h-4 text-amber-700" />
                    <span>Xác Thực Nâng Quyền Quản Trị Viên (Admin)</span>
                  </div>
                  <p className="text-[10.5px] text-amber-800 leading-relaxed">
                    Ứng dụng đang được bảo vệ bởi mã PIN. Vui lòng nhập đúng mã PIN để chuyển sang vai trò Quản Trị Viên:
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="password"
                      maxLength={6}
                      value={adminPinInput}
                      onChange={e => {
                        setAdminPinInput(e.target.value.replace(/\D/g, ''));
                        setAdminPinError('');
                      }}
                      placeholder="Mã PIN (4-6 số)"
                      className="w-36 px-3 py-1.5 bg-white border border-amber-300 rounded-xl text-xs font-mono text-center tracking-widest focus:ring-2 focus:ring-amber-500"
                    />
                    <button
                      type="button"
                      onClick={handleVerifyAdminPin}
                      className="px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      Xác Nhận PIN
                    </button>
                    <button
                      type="button"
                      onClick={handleVerifyAdminWithGoogle}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Xác thực bằng Google</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdminPinPrompt(false)}
                      className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Hủy
                    </button>
                  </div>
                  {adminPinError && (
                    <p className="text-[10px] text-rose-600 font-bold">{adminPinError}</p>
                  )}
                </div>
              )}

              {/* Cloud Account & Security Status */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3.5">
                <div className="flex items-center justify-between">
                  <h4 className="font-extrabold text-slate-800 text-xs flex items-center gap-1.5">
                    <Shield className="w-4 h-4 text-indigo-600" />
                    <span>Chứng Thực &amp; Phân Quyền Cloud (Firebase)</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() => refreshCloudStatus(selectedPid)}
                    disabled={isCheckingCloud}
                    className="px-2 py-1 text-[10px] font-bold text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <RefreshCw className={`w-3 h-3 ${isCheckingCloud ? 'animate-spin' : ''}`} />
                    <span>Làm mới</span>
                  </button>
                </div>

                {/* Current Google User Details */}
                <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {cloudUser?.photoURL ? (
                        <img
                          src={cloudUser.photoURL}
                          alt="Avatar"
                          className="w-8 h-8 rounded-full border border-slate-200"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs">
                          <UserIcon className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-slate-800 text-xs truncate">
                          {cloudUser?.displayName || 'Tài khoản Google'}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono truncate">
                          {cloudUser?.email || 'Chưa đăng nhập Google'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {currentRole === 'ADMIN' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">
                          <Crown className="w-3 h-3 text-emerald-600" />
                          ADMIN (Quản trị)
                        </span>
                      ) : currentRole === 'EDITOR' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-extrabold bg-indigo-100 text-indigo-800 border border-indigo-300">
                          <Users className="w-3 h-3 text-indigo-600" />
                          EDITOR (Kỹ sư)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-extrabold bg-slate-100 text-slate-700 border border-slate-300">
                          <Eye className="w-3 h-3 text-slate-500" />
                          VIEWER (Chỉ xem)
                        </span>
                      )}
                    </div>
                  </div>

                  {cloudUser && (
                    <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10.5px]">
                      <div>
                        <span className="text-slate-400 font-medium">Google UID: </span>
                        <span className="font-mono text-slate-700 select-all font-semibold">{cloudUser.uid}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-medium">Chủ dự án (Owner): </span>
                        <span className="font-semibold text-slate-700">
                          {cloudRoleInfo?.isOwner ? (
                            <span className="text-emerald-600 font-bold">Chính bạn (Project Owner)</span>
                          ) : cloudRoleInfo?.ownerEmail ? (
                            <span>{cloudRoleInfo.ownerEmail}</span>
                          ) : (
                            <span className="text-amber-600">Chưa liên kết Chủ sở hữu</span>
                          )}
                        </span>
                      </div>
                    </div>
                  )}

                  {!cloudUser && (
                    <div data-hnl-security-sign-in-wrap="true" className="pt-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const u = await signInWithGoogle();
                          if (u) refreshCloudStatus(selectedPid);
                        }}
                        className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-2"
                      >
                        <UserCheck className="w-4 h-4" />
                        <span>Đăng nhập Google để xác thực quyền</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Claim / Recover Ownership Action */}
                {canAttemptOwnerRecovery && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div className="text-[11px] text-amber-900 leading-relaxed">
                        <span className="font-bold">Khôi phục quyền chủ dự án: </span>
                        Firebase chưa xác nhận đầy đủ liên kết chủ sở hữu. Khôi phục quyền nếu tài khoản hiện tại đủ điều kiện.
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleClaimOwnership}
                        disabled={isClaiming}
                        className="px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm disabled:opacity-50"
                      >
                        <Crown className="w-3.5 h-3.5" />
                        <span>{isClaiming ? 'Đang khôi phục...' : 'Khôi phục quyền chủ dự án'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const u = await signInWithGoogle();
                          if (u) refreshCloudStatus(selectedPid);
                        }}
                        className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        Đổi tài khoản Google
                      </button>
                    </div>

                    {claimMsg && (
                      <div className={`p-2 rounded-lg text-[10.5px] font-bold ${claimMsg.type === 'success' ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-rose-100 text-rose-800 border border-rose-200'}`}>
                        {claimMsg.text}
                      </div>
                    )}
                  </div>
                )}

                {hasDifferentCloudOwner && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                    <div className="flex items-start gap-2 text-[11px] text-slate-700 leading-relaxed">
                      <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold">Dự án đã có Chủ sở hữu trên Cloud: </span>
                        <span className="font-mono">{cloudRoleInfo?.ownerEmail || 'tài khoản khác'}</span>. Tài khoản hiện tại không được tự nhận quyền Owner. Hãy liên hệ ADMIN/Owner để được cấp quyền.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => { const u = await signInWithGoogle(); if (u) refreshCloudStatus(selectedPid); }}
                      className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      Đổi tài khoản Google
                    </button>
                  </div>
                )}
              </div>

              {/* Roles matrix info */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2.5">
                <h4 className="font-extrabold text-slate-800 text-xs flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-slate-600" />
                  <span>Quyền theo vai trò</span>
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[10.5px]">
                  <div className="p-3 bg-white rounded-xl border border-emerald-200 space-y-1">
                    <div className="font-bold text-emerald-800 flex items-center gap-1">
                      <Crown className="w-3.5 h-3.5 text-emerald-600" />
                      ADMIN (Quản trị)
                    </div>
                    <p className="text-slate-500 leading-relaxed">
                      Toàn quyền: Tạo/xóa dự án, cấu hình định mức, xem đơn giá, xuất/nhập sao lưu toàn bộ, quản lý thành viên và bảo mật.
                    </p>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-indigo-200 space-y-1">
                    <div className="font-bold text-indigo-800 flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-indigo-600" />
                      EDITOR (Kỹ sư)
                    </div>
                    <p className="text-slate-500 leading-relaxed">
                      Cập nhật tiến độ Căn / Phòng, khối lượng, Defect, quân số/nhật ký thi công và ảnh hiện trường. Không xem đơn giá và không thể xóa/quản lý dự án.
                    </p>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-1">
                    <div className="font-bold text-slate-700 flex items-center gap-1">
                      <Eye className="w-3.5 h-3.5 text-slate-500" />
                      VIEWER (Chỉ xem)
                    </div>
                    <p className="text-slate-500 leading-relaxed">
                      Chế độ chỉ đọc: Xem tiến độ, mặt bằng, Defect, ảnh đính kèm và báo cáo. Bị khóa mọi thao tác sửa đổi dữ liệu.
                    </p>
                  </div>
                </div>
              </div>

              <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <h4 className="font-extrabold text-slate-800 text-xs flex items-center gap-1.5">
                      <Shield className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Thành viên & phân quyền</span>
                    </h4>
                    <p className="mt-1 text-[10px] text-slate-500">Xem theo từng dự án hoặc cập nhật quyền cho nhiều dự án.</p>
                  </div>
                  <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1" role="tablist" aria-label="Phạm vi phân quyền">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={memberAccessView === 'project'}
                      onClick={() => setMemberAccessView('project')}
                      className={`min-h-9 rounded-lg px-3 text-[10.5px] font-extrabold transition ${memberAccessView === 'project' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                    >
                      Theo dự án
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={memberAccessView === 'multi'}
                      onClick={() => setMemberAccessView('multi')}
                      className={`min-h-9 rounded-lg px-3 text-[10.5px] font-extrabold transition ${memberAccessView === 'multi' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                    >
                      Nhiều dự án
                    </button>
                  </div>
                </div>
              </div>

              {memberAccessView === 'multi' ? (
                <MultiProjectAccessPanel />
              ) : (
              /* Project-specific Members Whitelist */
              <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="font-extrabold text-slate-800 text-xs flex items-center gap-1.5">
                    <Shield className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Theo dự án</span>
                  </div>
                  {projects.length > 0 && (
                    <select
                      value={selectedPid}
                      onChange={e => setSelectedPid(e.target.value)}
                      className="px-2 py-1.5 text-[11px] font-semibold border border-slate-200 rounded-lg bg-slate-50 text-slate-700 w-full sm:w-auto max-w-full sm:max-w-[180px] truncate"
                    >
                      {projects.map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  )}
                </div>

                {canManageProjectMembers && <form onSubmit={handleAddMemberSafe} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                  <input
                    type="email"
                    value={newMemberEmail}
                    onChange={e => setNewMemberEmail(e.target.value)}
                    disabled={isSavingMember}
                    placeholder="email.nhanvien@gmail.com"
                    className="flex-1 min-w-0 w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      value={newMemberRole}
                      onChange={e => setNewMemberRole(e.target.value as UserRole)}
                      disabled={isSavingMember}
                      className="flex-1 sm:flex-initial px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
                    >
                      <option value="EDITOR">Kỹ sư</option>
                      <option value="VIEWER">Chỉ xem</option>
                      <option value="ADMIN">Quản trị</option>
                    </select>
                    <button
                      type="submit"
                      disabled={isSavingMember}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Thêm
                    </button>
                  </div>
                </form>}

                {!canManageProjectMembers && (
                  <div className="p-2.5 rounded-xl text-[10.5px] font-semibold bg-slate-50 text-slate-600 border border-slate-200">
                    Chỉ ADMIN/Owner được thêm, đổi vai trò hoặc thu hồi thành viên.
                  </div>
                )}

                {memberMsg && (
                  <div className={`p-2 rounded-xl text-[10.5px] font-bold border ${
                    memberMsg.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border-rose-200'
                  }`}>
                    {memberMsg.text}
                  </div>
                )}

                <QuickSortBar
                  itemCount={projectMembers.length}
                  options={[
                    { key: 'email', label: 'Tài khoản', kind: 'alpha' },
                    { key: 'role', label: 'Vai trò', kind: 'alpha' },
                    { key: 'assignedAt', label: 'Ngày phân quyền', kind: 'date', defaultOrder: 'desc' },
                  ]}
                  activeKey={memberSortBy}
                  order={memberSortOrder}
                  onChange={(key, order) => { setMemberSortBy(key); setMemberSortOrder(order); }}
                  onReset={() => { setMemberSortBy('email'); setMemberSortOrder('asc'); }}
                  summary={`${projectMembers.length} thành viên`}
                />

                <div className="flex items-center gap-1.5 rounded-lg border border-emerald-100 bg-emerald-50/60 px-2.5 py-1.5 text-[10px] font-bold text-emerald-800">
                  <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
                  Đang hoạt động: {activePresenceCount}/{projectMembers.length}
                  <span className="font-medium text-emerald-700">· trạng thái gần đúng trong 2 phút · cập nhật ~45 giây/lần</span>
                </div>

                {canReadAudit && currentMemberAudit?.failed && (
                  <p className="text-[9.5px] text-slate-500">Không tải được mốc thao tác gần nhất từ nhật ký.</p>
                )}
                <div className="space-y-1 pt-1 max-h-48 overflow-y-auto">
                  {projectMembers.length === 0 ? (
                    <p className="text-[10px] text-slate-400 italic py-2 text-center">
                      Chưa có thành viên riêng cho dự án này (Áp dụng quyền chung của thiết bị).
                    </p>
                  ) : (
                    sortedProjectMembers.map(m => {
                      const email = String(m.email || '').trim().toLowerCase();
                      const contact = getEffectiveMemberContact(email);
                      const phoneValue = contactDrafts[email] ?? contact?.phone ?? '';
                      const presence = presenceByEmail.get(email);
                      const presenceActive = presenceIsActive(presence);
                      const memberLastAction = currentMemberAudit?.byEmail.get(auditAccountKey(m.email));
                      const openPhoneEditor = () => {
                        setContactDrafts((prev) => ({ ...prev, [email]: contact?.phone || '' }));
                        setEditingContactEmail(email);
                      };
                      return (
                      <div
                        key={m.email}
                        className="p-2 bg-slate-50 rounded-xl border border-slate-100 text-xs space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="min-w-0">
                              {m.displayName && <div className="font-bold text-slate-800 truncate">{m.displayName}</div>}
                              <div className="font-semibold text-slate-600 truncate">{m.email}</div>
                              {canReadMemberContacts && contact?.phone && <div className="text-[10px] font-bold text-emerald-700 mt-0.5">☎ {contact.phone}</div>}
                              <div className={`mt-0.5 flex flex-wrap items-center gap-1 text-[9.5px] font-semibold ${presenceActive ? 'text-emerald-700' : 'text-slate-400'}`}>
                                <span className={`inline-block h-1.5 w-1.5 rounded-full ${presenceActive ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                                <span>{presenceRecencyLabel(presence)}</span>
                                {presence && <span>· {presenceModuleLabel(presence.module)} · {presenceClientLabel(presence)}</span>}
                              </div>
                              {presence && presenceLastSeenMs(presence) > 0 && (
                                <div className="mt-0.5 text-[9.5px] text-slate-500">
                                  Lần cuối hoạt động: {presenceExactTime(presenceLastSeenMs(presence))}
                                </div>
                              )}
                              {canReadAudit && currentMemberAudit && !currentMemberAudit.failed && (
                                <div data-hnl-member-latest-audit="true" className="mt-0.5 text-[9.5px] text-slate-600">
                                  {memberLastAction ? 'Thao tác gần nhất: '+formatLatestAuditTime(memberLastAction)
                                    : currentMemberAudit.truncated ? `Chưa thấy trong ${MEMBER_AUDIT_LIMIT} bản ghi mới nhất` : 'Chưa có thao tác ghi nhận'}
                                </div>
                              )}
                              {presence && Number.isFinite(Number(presence.lastLoginAt)) && Number(presence.lastLoginAt) > 0 && Number(presence.lastLoginAt) <= presenceNow && (
                                <div className="mt-0.5 text-[9.5px] text-slate-500">Đăng nhập Firebase gần nhất: {presenceExactTime(Number(presence.lastLoginAt))}</div>
                              )}
                            </div>
                            <span className={`px-1.5 py-0.5 rounded-md text-[9px] font-extrabold uppercase ${
                              m.role === 'ADMIN'
                                ? 'bg-rose-100 text-rose-700'
                                : m.role === 'EDITOR'
                                ? 'bg-blue-100 text-blue-700'
                                : 'bg-slate-200 text-slate-700'
                            }`}>
                              {m.role === 'ADMIN' ? 'Quản trị' : m.role === 'EDITOR' ? 'Kỹ sư' : 'Chỉ xem'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {canManageProjectMembers && editingContactEmail !== email && (
                              <button
                                type="button"
                                data-hnl-security-contact-phone-inline="true"
                                onClick={openPhoneEditor}
                                className="hidden px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[10px] font-extrabold hover:bg-slate-50 whitespace-nowrap"
                              >
                                {contact?.phone ? 'Sửa số điện thoại' : 'Thêm số điện thoại'}
                              </button>
                            )}
                            {canReadMemberContacts && <ContactMenu
                              target={{ name: m.displayName || m.email, phone: contact?.phone }}
                              context={{ type: 'member', projectId: selectedPid, entityId: email }}
                              triggerLabel={contact?.phone ? 'Liên hệ' : 'Chia sẻ'}
                            />}
                            {isCompanySuperAdmin && <button type="button" onClick={() => void handleRemotePinReset(m.email)} className="px-2 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 text-[9px] font-extrabold whitespace-nowrap" title="Vô hiệu hóa PIN cục bộ của người dùng khi thiết bị trực tuyến">Reset PIN</button>}
                            {canManageProjectMembers && <button
                              type="button"
                              onClick={() => handleRemoveMemberSafe(m.email)}
                              disabled={isSavingMember}
                              className="text-rose-500 hover:text-rose-700 p-1 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                              title="Thu hồi quyền thành viên"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>}
                          </div>
                        </div>
                        {canManageProjectMembers && (
                          editingContactEmail === email ? (
                            <ContactPhoneEditor
                              initialValue={phoneValue}
                              saving={savingContactEmail === email}
                              onSave={(value) => void handleSaveMemberContact(email, value)}
                              onCancel={() => {
                                setContactDrafts((prev) => { const next = { ...prev }; delete next[email]; return next; });
                                setEditingContactEmail('');
                              }}
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={openPhoneEditor}
                              data-hnl-security-contact-phone-action="true"
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[10px] font-extrabold hover:bg-slate-50"
                            >
                              {contact?.phone ? 'Sửa số điện thoại' : 'Thêm số điện thoại'}
                            </button>
                          )
                        )}
                        {!canReadMemberContacts && (
                          <div className="text-[9.5px] text-slate-400">Thông tin liên hệ được ẩn với vai trò Chỉ xem.</div>
                        )}
                      </div>
                    );
                    })
                  )}
                </div>
              </div>
              )}
            </div>
          )}

          {/* TAB 3: AUDIT LOG */}
          {canReadAudit && activeTab === 'audit' && (
            <div className="space-y-3">
              <div className="space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider">
                    Nhật ký hoạt động ({auditLogs.length})
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportLogsSafe}
                    disabled={auditLogs.length === 0}
                    className="px-2.5 py-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-colors disabled:opacity-40"
                  >
                    <Download className="w-3 h-3" />
                    <span>Xuất JSON</span>
                  </button>
                  {canManageSecuritySettings && (
                    <button
                      type="button"
                      onClick={handleClearLogs}
                      disabled={auditLogs.length === 0}
                      className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-colors disabled:opacity-40"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Xóa cache máy</span>
                    </button>
                  )}
                  </div>
                </div>
                <p className="text-[9.5px] text-slate-400 leading-relaxed">
                  “Xóa cache máy” chỉ xóa bản nhật ký lưu tạm trên thiết bị này; nhật ký hoạt động trên Firestore không bị xóa.
                </p>
              </div>

              <div className={`text-[9.5px] flex items-center gap-1 ${auditError ? 'text-rose-600' : 'text-slate-500'}`}>
                <span className={`w-1.5 h-1.5 rounded-full inline-block ${auditError ? 'bg-rose-500' : 'bg-emerald-500'}`} />
                {auditLoading
                  ? 'Đang tải nhật ký Cloud theo khoảng thời gian đã chọn...'
                  : auditError
                    ? `Không tải được nhật ký: ${auditError}`
                    : `${auditLoadedRange?.label || 'Chưa tải'} · ${auditLogs.length} bản ghi. Danh sách tải theo khoảng thời gian.`}
              </div>

              {latestFilteredAuditTime > 0 && (
                <p data-hnl-audit-latest-visible="true" className="text-[10px] font-semibold text-slate-700">
                  Thao tác mới nhất trong kết quả đang xem: {formatLatestAuditTime(latestFilteredAuditTime)}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                {([
                  ['today', 'Hôm nay'],
                  ['yesterday', 'Hôm qua'],
                  ['7d', '7 ngày'],
                  ['30d', '30 ngày'],
                  ['date', 'Chọn ngày'],
                ] as Array<[AuditRangeMode, string]>).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setAuditRangeMode(mode)}
                    className={`rounded-lg border px-2.5 py-1.5 text-[9.5px] font-extrabold transition-colors ${
                      auditRangeMode === mode
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                {auditRangeMode === 'date' && (
                  <input
                    type="date"
                    value={auditSelectedDate}
                    onChange={(event) => setAuditSelectedDate(event.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[9.5px] font-bold text-slate-700"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <input
                  type="search"
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                  placeholder="Tìm thao tác, vị trí, bản ghi..."
                  className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-slate-700 outline-none focus:border-indigo-400"
                />
                <select
                  value={auditUserFilter}
                  onChange={(e) => setAuditUserFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-bold text-slate-600"
                >
                  <option value="all">Mọi tài khoản</option>
                  {auditUsers.map(([email, label]) => <option key={email} value={email}>{label}</option>)}
                </select>
                <select
                  value={auditModuleFilter}
                  onChange={(e) => setAuditModuleFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-bold text-slate-600"
                >
                  <option value="all">Mọi module</option>
                  {auditModules.map((module) => <option key={module} value={module}>{auditModuleLabel(module)}</option>)}
                </select>
                <select
                  value={auditClientFilter}
                  onChange={(e) => setAuditClientFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-bold text-slate-600"
                >
                  <option value="all">Mọi thiết bị</option>
                  {auditClients.map((client) => (
                    <option key={client} value={client}>
                      {client === 'DESKTOP' ? 'Windows EXE' : client === 'APK' ? 'Android APK' : client === 'WEB' ? 'Web' : client}
                    </option>
                  ))}
                </select>
              </div>

              <QuickSortBar
                itemCount={filteredAuditLogs.length}
                options={[
                  { key: 'date', label: 'Thời gian', kind: 'date', defaultOrder: 'desc' },
                  { key: 'action', label: 'Thao tác', kind: 'alpha' },
                  { key: 'user', label: 'Tài khoản', kind: 'alpha' },
                ]}
                activeKey={auditSortBy}
                order={auditSortOrder}
                onChange={(key, order) => { setAuditSortBy(key); setAuditSortOrder(order); }}
                onReset={() => { setAuditSortBy('date'); setAuditSortOrder('desc'); }}
                summary={`${filteredAuditLogs.length}/${auditLogs.length} bản ghi`}
              />

              {auditLoading ? (
                <div className="bg-slate-50 p-6 rounded-2xl border border-slate-200 text-center text-slate-500 text-[10px] font-semibold">
                  Đang tải nhật ký từ Cloud...
                </div>
              ) : auditLogs.length === 0 ? (
                <div className="bg-slate-50 p-6 rounded-2xl border border-slate-200 text-center text-slate-400 space-y-1">
                  <FileText className="w-8 h-8 mx-auto opacity-30 mb-1" />
                  <p className="font-bold text-xs">Chưa có bản ghi nhật ký nào</p>
                  <p className="text-[10px]">Các thao tác quan trọng sẽ được tự động lưu vết tại đây.</p>
                </div>
              ) : filteredAuditLogs.length === 0 ? (
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 text-center text-slate-400 text-[10px] font-semibold">
                  Không có bản ghi phù hợp bộ lọc.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
                  {sortedAuditLogs.map(log => {
                    const userLabel = log.actorName || log.userName || log.actorEmail || log.userEmail || 'Không xác định';
                    const changedEntries = Object.entries(log.changedFields || {}) as Array<[string, { before: any; after: any }]>;
                    const userChangedEntries = changedEntries.filter(([field]) => !auditTechnicalFields.has(field));
                    const contextSummary = auditContextSummary(log);
                    const primaryChange = userChangedEntries[0];
                    return (
                    <details
                      key={log.id}
                      className="group p-2.5 bg-white border border-slate-200 rounded-xl text-xs hover:bg-slate-50/50 transition-colors"
                    >
                      <summary className="cursor-pointer list-none">
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[10.5px] text-slate-800 leading-relaxed">
                                <span className="font-extrabold">{userLabel}</span>{' '}
                                <span className="font-semibold">{auditActionSentence(log)}</span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[9px] text-slate-500">
                                <span>{formatDateTime(log.timestamp)}</span>
                                <span>·</span>
                                <span>{auditClientShortLabel(log)}</span>
                                <span className={`rounded px-1.5 py-0.5 font-bold ${log.syncStatus === 'PENDING' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                                  {log.syncStatus === 'PENDING' ? 'Chờ đồng bộ' : 'Đã đồng bộ'}
                                </span>
                              </div>
                            </div>
                            <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
                          </div>
                          {contextSummary && (
                            <div className="text-[9.5px] text-indigo-800 line-clamp-2">
                              <span className="font-extrabold">Liên quan:</span> {contextSummary}
                            </div>
                          )}
                          {primaryChange && (
                            <div className="text-[9.5px] text-slate-700 line-clamp-2">
                              <span className="font-extrabold">{auditFieldLabel(primaryChange[0])}:</span>{' '}
                              {auditReadableChange(log, primaryChange[0], primaryChange[1])}
                              {userChangedEntries.length > 1 && <span className="text-slate-400"> · +{userChangedEntries.length - 1} thay đổi khác</span>}
                            </div>
                          )}
                        </div>
                      </summary>

                      <div className="pt-2 mt-2 border-t border-slate-100 space-y-2">
                        {contextSummary && (
                          <div className="rounded-lg border border-indigo-100 bg-indigo-50/50 px-2 py-1.5 text-[9.5px] text-indigo-800">
                            <span className="font-extrabold">Liên quan:</span> {contextSummary}
                          </div>
                        )}

                        {userChangedEntries.length > 0 && (
                          <div className="space-y-1.5 rounded-lg bg-slate-50 p-2 border border-slate-100">
                            <div className="text-[9px] font-extrabold uppercase tracking-wide text-slate-500">Nội dung thay đổi</div>
                            {userChangedEntries.map(([field, change]) => (
                              <div key={field} className="text-[9.5px] leading-relaxed text-slate-700">
                                <span className="font-extrabold text-slate-700">{auditFieldLabel(field)}:</span>{' '}
                                <span>{auditReadableChange(log, field, change)}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {userChangedEntries.length === 0 && changedEntries.length > 0 && (
                          <div className="rounded-lg border border-slate-100 bg-slate-50 p-2 text-[9.5px] text-slate-500">
                            Chỉ cập nhật thông tin đồng bộ hệ thống; không có thay đổi nghiệp vụ cần hiển thị.
                          </div>
                        )}

                        {changedEntries.length === 0 && (log.beforeData !== undefined || log.afterData !== undefined) && (
                          <div className="rounded-lg border border-slate-100 bg-slate-50 p-2 text-[9.5px] text-slate-600">
                            Đã cập nhật dữ liệu của bản ghi này.
                          </div>
                        )}

                        <details className="rounded-lg border border-slate-200 bg-white px-2 py-1.5">
                          <summary className="hnl-native-disclosure cursor-pointer text-[9px] font-bold text-slate-500">
                            Chi tiết kỹ thuật
                          </summary>
                          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[8.5px] text-slate-500">
                            {(log.actorEmail || log.userEmail) && <span>Email: <strong className="text-slate-700">{log.actorEmail || log.userEmail}</strong></span>}
                            <span>Vai trò: <strong className="text-slate-700">{auditRoleLabel(log.actorRole)}</strong></span>
                            <span>Ứng dụng: <strong className="text-slate-700">{auditClientLabel(log)}</strong></span>
                            {log.deviceName && <span>Thiết bị: <strong className="text-slate-700">{log.deviceName}</strong></span>}
                            {log.deviceId && <span className="font-mono">ID thiết bị …{String(log.deviceId).slice(-8)}</span>}
                            {log.recordId && <span>Mã bản ghi: <strong className="font-mono text-slate-700">{log.recordId}</strong></span>}
                            {log.appVersion && <span>Phiên bản: <strong className="text-slate-700">{log.appVersion}</strong></span>}
                            {log.details && <span>Mô tả gốc: <strong className="text-slate-700">{auditFriendlyDetails(log)}</strong></span>}
                          </div>
                        </details>
                      </div>
                    </details>
                  )})}
                </div>
              )}

              {auditHasMore && !auditLoading && (
                <button
                  data-hnl-security-load-audit="true"
                  type="button"
                  onClick={() => void handleLoadMoreAudit()}
                  disabled={auditLoadingMore}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[10px] font-extrabold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {auditLoadingMore ? 'Đang tải thêm...' : 'Tải thêm nhật ký cũ hơn'}
                </button>
              )}
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-slate-100 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};
