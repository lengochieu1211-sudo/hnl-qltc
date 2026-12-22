import React, { useState, useEffect, useRef } from 'react';
import { 
  CloudCheck, 
  FileSpreadsheet, 
  CheckCircle2, 
  ExternalLink,
  FileText,
  Folder,
  Cloud,
  Bell,
  Shield,
  Check,
  X
} from 'lucide-react';
import { APP_VERSION } from '../config/appVersion';
import { BUILD_METADATA } from '../config/buildMetadata';
import { UndoRedoControls } from './UndoRedoControls';
import { GoogleAuthStatus } from '../types';
import { formatDateTime } from '../utils/dateFormatter';
import { useFormatSettings } from '../utils/numberUtils';

import { UserRole } from '../utils/securityUtils';
import { getFirebaseAuthStatus, subscribeToFirebaseAuthStatus } from '../lib/firebase';
import { isSuperAdminEmail } from '../config/superAdmin';

interface GoogleAuthHeaderProps {
  projectName: string;
  appDisplayName?: string;
  logoUrl?: string;
  projectId?: string;
  setProjectName: (name: string) => void;
  onSyncAll: () => Promise<{ success: boolean; url?: string; message?: string }>;
  isSyncing: boolean;
  onOpenExportPdf?: () => void;
  onExportExcel?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onOpenProjectManager?: (tab?: 'projects' | 'sync') => void;
  onOpenSecurity?: () => void;
  lastUpdatedAt?: number;
  dueDateAlertCount?: number;
  onOpenNotificationCenter?: () => void;
  userRole?: UserRole;
}

export const GoogleAuthHeader: React.FC<GoogleAuthHeaderProps> = ({
  projectName,
  appDisplayName = 'HNL QLTC',
  logoUrl = '',
  projectId,
  setProjectName,
  onSyncAll,
  isSyncing,
  onOpenExportPdf,
  onExportExcel,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  onOpenProjectManager,
  onOpenSecurity,
  lastUpdatedAt,
  dueDateAlertCount = 0,
  onOpenNotificationCenter,
  userRole,
}) => {
  const [authStatus, setAuthStatus] = useState<GoogleAuthStatus>({ authenticated: false });
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [syncResult, setSyncResult] = useState<{ url?: string; message?: string } | null>(null);
  const [isEditingProject, setIsEditingProject] = useState(false);
  const [tempProjectName, setTempProjectName] = useState(projectName);
  const projectEditScope=useRef<{id?:string;name:string}|null>(null);

  useFormatSettings();
  const isSuperAdmin = isSuperAdminEmail(authStatus.email);

  const checkAuthStatus = async () => {
    setLoadingAuth(true);
    setAuthStatus(getFirebaseAuthStatus());
    setLoadingAuth(false);
  };

  useEffect(() => {
    if (isEditingProject&&(userRole!=='ADMIN'||projectEditScope.current?.id!==projectId||projectEditScope.current?.name!==projectName)){
      projectEditScope.current=null;setIsEditingProject(false);
    }
  }, [userRole,isEditingProject,projectId,projectName]);

  // Keep the edit draft aligned with the project currently shown in the header.
  // Without this, the component can keep the initial fallback ('Dự án chưa đặt tên')
  // after switching/hydrating another project and then commit that stale value on blur.
  useEffect(() => {
    if (!isEditingProject) setTempProjectName(projectName);
  }, [projectName, projectId, isEditingProject]);

  useEffect(() => {
    checkAuthStatus();

    const unsubscribe = subscribeToFirebaseAuthStatus((status) => {
      setAuthStatus(status);
      setLoadingAuth(false);
    });
    return unsubscribe;
  }, []);

  const cancelProjectName=()=>{
    projectEditScope.current=null;setIsEditingProject(false);
  };
  const commitProjectName=()=>{
    const scope=projectEditScope.current,nextName=tempProjectName.trim();
    if(!scope||scope.id!==projectId||scope.name!==projectName||userRole!=='ADMIN'||!nextName)return;
    cancelProjectName();
    if(nextName!==projectName)setProjectName(nextName);
  };
  const handleTriggerSync = async () => {
    if (!authStatus.authenticated) {
      onOpenSecurity?.();
      return;
    }

    const result = await onSyncAll();
    if (result.success && result.url) {
      setSyncResult({ url: result.url, message: result.message });
    }
  };

  

  return (
    <>
      {/* With viewport-fit=cover and black-translucent iOS status bar, keep the
          sticky project title/logo below the notch. Landscape needs side insets.
          Insets are supplied by the browser (0 on screens without a cutout),
          so avoid device-name / user-agent-specific hardcoded padding. */}
      <div data-hnl-global-header className="safe-area-top bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30 shadow-lg"
        style={{ paddingLeft: 'env(safe-area-inset-left, 0px)', paddingRight: 'env(safe-area-inset-right, 0px)' }}>
        <div className="w-full px-3 sm:px-4 py-2 sm:py-3">
          <div className="lg:flex lg:items-center lg:gap-3">
          {/* Top Header Row */}
          <div className="flex items-center justify-between mb-1.5 sm:mb-2 lg:mb-0 lg:min-w-0 lg:flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center overflow-hidden shrink-0 select-none bg-transparent">
                <img
                  src={logoUrl || `/icon.png?v=${APP_VERSION}-brand20260921`}
                  alt={appDisplayName || 'HNL Quản Lý Thi Công'}
                  onError={(e) => { if (!e.currentTarget.src.includes('/icon.png')) e.currentTarget.src = `/icon.png?v=${APP_VERSION}-brand20260921`; }}
                  className="w-full h-full object-contain"
                  draggable={false}
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {BUILD_METADATA.environment === 'DEV' && (
                    <span className="shrink-0 rounded-md border border-amber-400/70 bg-amber-400/15 px-1.5 py-0.5 text-[9px] font-black tracking-[0.12em] text-amber-300" title="Môi trường DEV tách biệt PROD">
                      DEV
                    </span>
                  )}
                  {isEditingProject ? (
                    <div data-hnl-project-name-editor className="flex min-w-0 flex-1 basis-full items-center gap-2 sm:basis-auto">
                      <input type="text" aria-label="Tên dự án" value={tempProjectName}
                        onChange={e=>setTempProjectName(e.target.value)}
                        onBlur={e=>{
                          if(window.matchMedia('(min-width: 1024px)').matches&&!e.currentTarget.parentElement?.contains(e.relatedTarget as Node|null))commitProjectName();
                        }}
                        onKeyDown={e=>{
                          if(e.nativeEvent.isComposing)return;
                          if(e.key==='Enter'){e.preventDefault();commitProjectName();}
                          else if(e.key==='Escape'){e.stopPropagation();cancelProjectName();}
                        }}
                        className="min-w-0 flex-1 rounded-lg border border-indigo-300 bg-slate-800 px-2 py-1.5 text-xs font-bold text-white outline-none" autoComplete="off" spellCheck={false} autoFocus />
                      <button type="button" aria-label="Lưu tên dự án" title="Lưu" disabled={!tempProjectName.trim()}
                        onClick={commitProjectName} className="inline-flex shrink-0 items-center justify-center bg-emerald-600 text-white p-1.5 rounded-lg hover:bg-emerald-700 disabled:opacity-40 lg:hidden"><Check aria-hidden="true" className="w-3.5 h-3.5"/></button>
                      <button type="button" aria-label="Hủy đổi tên dự án" title="Hủy"
                        onClick={cancelProjectName} className="inline-flex shrink-0 items-center justify-center bg-slate-200 text-slate-700 p-1.5 rounded-lg hover:bg-slate-300 lg:hidden"><X aria-hidden="true" className="w-3.5 h-3.5"/></button>
                    </div>
                  ) : (
                    <h1 data-hnl-project-name-display
                      onClick={() => {
                        if (userRole === 'ADMIN') {
                          // Snapshot the visible/current project name at the exact moment edit starts.
                          projectEditScope.current={id:projectId,name:projectName};
                          setTempProjectName(projectName);
                          setIsEditingProject(true);
                        }
                      }}
                      className={`text-xs sm:text-sm font-bold text-slate-100 flex items-center gap-1 transition-colors truncate ${userRole === 'ADMIN' ? 'cursor-pointer hover:text-blue-300' : 'cursor-default'}`}
                      title={userRole === 'ADMIN' ? 'Nhấn để sửa tên dự án' : 'Chỉ ADMIN được sửa thông tin dự án'}
                    >
                      <span className="truncate">{projectName}</span>
                      {userRole === 'ADMIN' && <span className="text-[10px] text-slate-400 font-normal shrink-0">(Sửa)</span>}
                    </h1>
                  )}
                </div>

                <div className="flex items-center gap-2 mt-0.5 min-w-0">
                  {lastUpdatedAt && (
                    <span className="text-[9px] sm:text-[10px] text-slate-400" title="Thời điểm dữ liệu dự án được nhập/cập nhật gần nhất">
                      {formatDateTime(lastUpdatedAt)}
                    </span>
                  )}
                </div>
              </div>
            </div>

          </div>

          {/* Action & Control Toolbar Row */}
          <div data-hnl-header-actions className="flex items-center justify-between gap-1.5 bg-slate-800/90 rounded-xl p-1.5 border border-slate-700/70 mt-1.5 lg:mt-0 lg:shrink-0 shadow-inner overflow-hidden">
            {/* Left: Undo / Redo (Icon arrows only) */}
            <div className="shrink-0">
              <UndoRedoControls
                onUndo={onUndo}
                onRedo={onRedo}
                canUndo={canUndo}
                canRedo={canRedo}
                variant="dark"
                showLabel={false}
                className="[&>button]:min-h-9 [&>button]:min-w-9"
              />
            </div>

            {/* Right: Quick Action Buttons - Uniform sizing on mobile, icon + label on PC */}
            <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar shrink min-w-0">
              {/* Notification Bell button */}
              {onOpenNotificationCenter && (
                <button
                  onClick={onOpenNotificationCenter}
                  className="relative min-h-9 min-w-9 p-1.5 sm:px-2.5 sm:py-1.5 bg-slate-800 hover:bg-slate-700 text-amber-300 rounded-lg transition-all shadow-sm active:scale-95 shrink-0 border border-slate-700 cursor-pointer flex items-center justify-center"
                  title={dueDateAlertCount > 0 ? `${dueDateAlertCount} cảnh báo đến hạn/quá hạn · mở Trung tâm thông báo` : 'Trung tâm thông báo tiến độ, checklist & defect'}
                  aria-label={dueDateAlertCount > 0 ? `Có ${dueDateAlertCount} cảnh báo đến hạn hoặc quá hạn` : 'Mở Trung tâm thông báo'}
                >
                  <Bell className="w-4 h-4 text-amber-300 shrink-0" />
                  {dueDateAlertCount > 0 && (
                    <span className="absolute -top-1 -right-1 bg-rose-500 text-white text-[9px] font-black w-4 h-4 rounded-full flex items-center justify-center animate-pulse border border-slate-900 shadow-sm">
                      {dueDateAlertCount > 99 ? '99+' : dueDateAlertCount}
                    </span>
                  )}
                </button>
              )}

              {/* Nút Bảo Mật & Phân Quyền */}
              {onOpenSecurity && (
                <button
                  onClick={onOpenSecurity}
                  className="flex min-h-9 min-w-9 items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-blue-200 p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95 shrink-0 border border-slate-700 cursor-pointer whitespace-nowrap"
                  title="Trung tâm bảo mật, khóa mã PIN & phân quyền"
                >
                  <Shield className="w-4 h-4 text-blue-400 shrink-0" />
                  <span className="hidden sm:inline">Bảo Mật</span>
                  {userRole && (
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider ${
                      userRole === 'ADMIN' 
                        ? 'bg-rose-950/90 text-rose-300 border border-rose-700/80' 
                        : userRole === 'EDITOR' 
                        ? 'bg-blue-950/90 text-blue-300 border border-blue-700/80' 
                        : 'bg-slate-700 text-slate-300 border border-slate-600'
                    }`}>
                      {userRole === 'ADMIN' ? (isSuperAdmin ? 'Super Admin' : 'Admin') : userRole === 'EDITOR' ? 'Kỹ Sư' : 'Chỉ Xem'}
                    </span>
                  )}
                </button>
              )}

              {/* Nút Dự án nằm bên trái nút Đồng bộ */}
              {onOpenProjectManager && (
                <button
                  onClick={() => onOpenProjectManager('projects')}
                  className="flex min-h-9 min-w-9 items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-100 p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95 shrink-0 border border-slate-700 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 focus-visible:ring-offset-2"
                  title="Quản lý danh sách dự án"
                >
                  <Folder className="w-4 h-4 text-blue-200 shrink-0" />
                  <span className="hidden sm:inline">Dự án</span>
                </button>
              )}

              {/* Nút Báo Cáo PDF & Excel */}
              {onOpenExportPdf && (
                <button
                  onClick={onOpenExportPdf}
                  className="flex min-h-9 min-w-9 items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-100 p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95 shrink-0 border border-slate-700 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 focus-visible:ring-offset-2"
                  title="Xuất Báo Cáo PDF & Excel"
                >
                  <FileText className="w-4 h-4 text-emerald-200 shrink-0" />
                  <span className="hidden sm:inline">Báo Cáo</span>
                </button>
              )}

              {/* Nút Mở Google Sheets */}
              {syncResult?.url && (
                <a
                  href={syncResult.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-9 min-w-9 items-center justify-center gap-1.5 text-xs bg-emerald-700/90 hover:bg-emerald-600 text-white p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg font-bold transition-colors shrink-0 shadow-sm whitespace-nowrap"
                  title="Mở Google Sheets"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">Sheets</span>
                </a>
              )}
            </div>
          </div>
          </div>



          {syncResult?.message && (
            <div className="mt-2 text-[11px] bg-emerald-900/60 border border-emerald-500/40 text-emerald-200 p-2 rounded flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{syncResult.message}</span>
              </div>
              <button 
                onClick={() => setSyncResult(null)} 
                className="text-slate-400 hover:text-white text-xs font-bold px-1"
              >
                ✕
              </button>
            </div>
          )}
        </div>
      </div>

    </>
  );
};
