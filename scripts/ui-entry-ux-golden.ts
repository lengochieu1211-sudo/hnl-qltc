import fs from 'node:fs';
import { shouldShowOwnerRecovery, type OwnerRecoverySnapshot } from '../src/utils/ownerRecoveryVisibility';
import { buildCrewReportMatrices, buildCrewReportRows, buildCrewReportText } from '../src/utils/crewReportUtils';
import { catalogOrderRank, reorderVisibleCatalogItems } from '../src/utils/catalogDisplayOrder';

// HNL theme regression: reachable AI/project gradients must stay readable in dark mode.
const hnlThemeCss = fs.readFileSync('src/index.css', 'utf8');
const hnlAiThemeSource = fs.readFileSync('src/features/ai/AiAssistantPage.tsx', 'utf8');
const hnlProjectThemeSource = fs.readFileSync('src/components/ProjectManagerModal.tsx', 'utf8');
for (const marker of ['hnl-ai-hero']) {
  if (!hnlAiThemeSource.includes(marker) || !hnlThemeCss.includes(`html[data-hnl-theme="dark"] .${marker}`)) {
    throw new Error(`HNL AI dark-mode gradient guard missing: ${marker}`);
  }
}
for (const marker of ['hnl-project-selected-card', 'hnl-multiproject-sync-header']) {
  if (!hnlProjectThemeSource.includes(marker) || !hnlThemeCss.includes(`html[data-hnl-theme="dark"] .${marker}`)) {
    throw new Error(`HNL project manager dark-mode gradient guard missing: ${marker}`);
  }
}

// Regression contract for the unified project/sync/security/settings entry UX.
const read = (path: string) => fs.readFileSync(path, 'utf8');
const assert = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

const projectManager = read('src/components/ProjectManagerModal.tsx');
assert(!projectManager.includes('Top Tab Bar Switcher'), 'Project list must not expose Sync/Backup tab switcher');
assert(!projectManager.includes('setModalTab('), 'ProjectManager destination must stay fixed by caller initialTab');
assert(projectManager.includes("const modalTab: 'sync' | 'projects' = initialTab === 'sync' ? 'sync' : 'projects';"), 'Dedicated Project/Sync destination mode missing');
assert(projectManager.includes('Trung tâm đồng bộ & sao lưu dự án'), 'Sync Center title missing');
assert(projectManager.includes('title="Đóng"'), 'Sync Center / Project Manager must keep an explicit X close affordance');
const syncStart = projectManager.indexOf("{modalTab === 'sync' && (");
const projectsStart = projectManager.indexOf("{modalTab === 'projects' && (", syncStart + 1);
assert(syncStart >= 0 && projectsStart > syncStart, 'Cannot isolate Sync Center JSX');
const syncCenter = projectManager.slice(syncStart, projectsStart);
assert(!syncCenter.includes('<details'), 'Opened Sync Center must show its function groups without nested collapsed details');
assert(!syncCenter.includes('<summary'), 'Opened Sync Center must not expose nested disclosure summaries');
assert(!syncCenter.includes('ExpandCollapseIndicator'), 'Opened Sync Center must not render nested expand/collapse controls');
assert(!syncCenter.includes('Mở rộng') && !syncCenter.includes('Thu gọn'), 'Sync Center must not render Mở rộng/Thu gọn text');
assert(syncCenter.includes('Cài đặt sao lưu nâng cao'), 'Advanced backup settings must remain visible');
assert(syncCenter.includes('Công cụ đồng bộ nâng cao'), 'Advanced sync tools must remain visible');
assert(syncCenter.includes('Đồng bộ lại dự án này'), 'Manual project re-sync action must remain available');
assert(syncCenter.includes('Xuất bản sao JSON') && syncCenter.includes('Khôi phục từ JSON'), 'JSON backup/restore actions must remain available');
assert(projectManager.includes("'● Ngoại tuyến'") && !projectManager.includes("'● Offline'"), 'Project Manager must use Vietnamese offline wording');

assert(projectManager.includes('inline?: boolean;'), 'ProjectManager must expose an inline mode for the Settings sheet business content');
assert(projectManager.includes("inline ? 'w-full'"), 'Inline Sync Center content must not add its own fixed backdrop inside the shared Settings sheet');
assert(projectManager.includes('{!inline && <div className="flex items-center justify-between pb-3'), 'Inline Sync Center must suppress duplicate modal chrome/header');

const homeDashboardWordingUi = read('src/components/HomeDashboard.tsx');
assert(homeDashboardWordingUi.includes('Đang ngoại tuyến:') && !homeDashboardWordingUi.includes('Đang offline:'), 'Home Dashboard must use Vietnamese offline wording');

const header = read('src/components/GoogleAuthHeader.tsx');
assert(!header.includes('<Wifi'), 'Header Wi-Fi badge must stay removed');
assert(!header.includes('<WifiOff'), 'Header offline Wi-Fi badge must stay removed');
assert(!header.includes('GoogleAuthModal'), 'Header Google login shortcut/modal must stay removed');
assert(header.includes("onOpenProjectManager('projects')"), 'Header Project button must open Project List only');
assert(header.includes('data-hnl-global-header'), 'Global header must expose a stable Runtime Golden measurement hook');
const notchNavSource = read('src/components/BottomNav.tsx');
// P1 iOS notch regression: fullscreen PWA content must not sit under the
// camera/status bar; retain Android and non-notched zero-inset behavior.
const viewportMeta = read('index.html');
const cssSafeArea = read('src/index.css');
assert(viewportMeta.includes('viewport-fit=cover') && viewportMeta.includes('black-translucent'), 'iOS fullscreen browser contract must be explicit');
assert(cssSafeArea.includes('.safe-area-top { padding-top: env(safe-area-inset-top); }'), 'Shared top safe-area utility must remain available');
assert(header.includes('data-hnl-global-header className="safe-area-top '), 'Sticky global header must reserve iPhone notch/status bar top inset');
assert(header.includes("paddingLeft: 'env(safe-area-inset-left, 0px)'") && header.includes("paddingRight: 'env(safe-area-inset-right, 0px)'"), 'Sticky header must protect landscape iPhone cutout edges');
assert(notchNavSource.includes("paddingBottom: 'env(safe-area-inset-bottom, 0px)'") && notchNavSource.includes("paddingLeft: 'env(safe-area-inset-left, 0px)'") && notchNavSource.includes("paddingRight: 'env(safe-area-inset-right, 0px)'"), 'Mobile bottom nav must protect home indicator and landscape cutout edges');
assert(header.includes('sticky top-0 z-30') && notchNavSource.includes('fixed bottom-0 left-0 right-0 z-40'), 'Safe-area patch must retain sticky header and fixed thumb navigation');
assert(header.includes('lg:flex lg:items-center lg:gap-3') && header.includes('lg:mb-0 lg:min-w-0 lg:flex-1') && header.includes('lg:mt-0 lg:shrink-0'), 'Desktop header must merge identity + quick actions into one compact lg+ row while mobile keeps the two-row flow');
assert(header.includes('data-hnl-header-actions'), 'Header quick actions must expose a stable runtime hook');
assert(header.includes('[&>button]:min-h-9 [&>button]:min-w-9') && (header.match(/min-h-9 min-w-9/g) || []).length >= 5, 'Header mobile actions must retain >=36px touch targets');

const security = read('src/components/SecurityModal.tsx');
assert(security.includes('Tài khoản Google/Firebase'), 'Security Center must own Google/Firebase account entry');
assert(security.includes('handleAccountSignIn'), 'Security Center sign-in handler missing');
assert(security.includes('handleAccountSignOut'), 'Security Center sign-out handler missing');
assert(!security.includes('PIN được lưu theo dạng bảo mật một chiều'), 'Settings PIN tab must omit the redundant paragraph.');
assert(!security.includes('Không có mã PIN chung hoặc PIN đặc biệt để mở khóa.'), 'Settings PIN tab must remain compact.');
assert(security.includes('Quên PIN? Đặt lại bằng Google'), 'PIN recovery copy must use the plain Google-account wording.');
assert(!security.includes('Mã PIN chỉ dùng để khóa màn hình ứng dụng trên thiết bị và được băm 1 chiều PBKDF2 SHA-256.'), 'User-facing PIN help must not expose PBKDF2/SHA-256 jargon.');
const appLockOverlay = read('src/components/AppLockOverlay.tsx');
assert(appLockOverlay.includes('PIN được lưu theo dạng bảo mật một chiều') && appLockOverlay.includes('không có PIN chung để mở khóa'), 'Locked-screen security explanation remains unchanged.');
assert(appLockOverlay.includes('Quên PIN? Đặt lại bằng Google'), 'Locked-screen PIN recovery must match Security Center wording.');
assert(!appLockOverlay.includes('<span>Quên mã PIN? Đặt lại bằng Google Auth</span>'), 'Locked-screen PIN recovery must not expose Google Auth jargon.');

const windowsSyncBridge = read('src/components/WindowsDesktopSyncBridgeCard.tsx');
assert(windowsSyncBridge.includes('Hệ thống tự kiểm tra:'), 'Windows pending-file help must explain checks in plain language.');
assert(windowsSyncBridge.includes('Nếu có lỗi:'), 'Windows pending-file help must explain fail-safe behavior in plain language.');
assert(windowsSyncBridge.includes('thử lại tối đa 50 mục mỗi lần'), 'Windows pending-file help must retain the 50-item retry limit.');
for (const jargon of ['Cấu trúc staging:', 'Fail-closed:', 'attemptToken/photoId', 'không tạo ACK', 'Cloud-verified', 'Firebase Auth/RBAC + R2 upload']) {
  assert(!windowsSyncBridge.includes(jargon), `Windows user help still exposes technical jargon: ${jargon}`);
}

const signOutPrompt = 'Bạn có chắc muốn đăng xuất tài khoản Google/Firebase không?';
const globalConfirm = read('src/components/GlobalConfirmModal.tsx');
const confirmAsyncSource = read('src/utils/confirmAsync.ts');
const firebaseFacade = read('src/lib/firebase.ts');
const securityUtils = read('src/utils/securityUtils.ts');
assert(firebaseFacade.includes('export async function signOutGoogle(): Promise<void>'), 'Firebase facade must centralize sign-out confirmation');
assert(firebaseFacade.includes(signOutPrompt), 'Central Firebase sign-out guard prompt missing');
assert(firebaseFacade.includes("confirmLabel: 'Đăng xuất'"), 'Central sign-out guard must expose an explicit Đăng xuất action');
assert(firebaseFacade.includes('if (!consumeForcedSignOut())'), 'Central sign-out guard must preserve forced security sign-out bypass');
assert(firebaseFacade.includes('await signOutGoogleBase();'), 'Central sign-out guard must delegate to the original Firebase sign-out implementation');
assert(firebaseFacade.includes('export const signOutFirebaseAccount = signOutGoogle;'), 'Firebase account alias must share the centralized sign-out guard');
assert(confirmAsyncSource.includes('options: ConfirmOptions = {}'), 'confirmAsync must remain backwards compatible while supporting action labels');
assert(confirmAsyncSource.includes('markNextSignOutAsForced'), 'One-shot forced sign-out marker missing');
assert(confirmAsyncSource.includes('consumeForcedSignOut'), 'One-shot forced sign-out consumer missing');
assert(securityUtils.includes('markNextSignOutAsForced();'), 'Remote SUPER ADMIN PIN reset must mark the next sign-out as forced');
assert(globalConfirm.includes("confirmData.title || 'Xác nhận'"), 'Global confirmation modal must support a sign-out-specific title');
assert(globalConfirm.includes("confirmData.confirmLabel || 'Đồng ý'"), 'Global confirmation modal must support a sign-out-specific confirm label');
assert(globalConfirm.includes("confirmData.cancelLabel || 'Hủy'"), 'Global confirmation modal must support a sign-out-specific cancel label');
const appSource = read('src/App.tsx');
assert(appSource.includes("SUPER ADMIN đã đặt lại mã PIN"), 'Forced security sign-out flow after SUPER ADMIN PIN reset must remain intact');
assert(appSource.includes('void signOutGoogle();'), 'Forced security sign-out must remain automatic after a remote PIN reset');

const settingsAccordion = read('src/components/SettingsAccordionCard.tsx');
const featureSheet = read('src/components/SettingsFeatureSheet.tsx');
assert(settingsAccordion.includes('<details'), 'Shared Settings entry must retain semantic details anchor for existing navigation');
assert(settingsAccordion.includes('<summary'), 'Shared Settings entry must retain a compact semantic trigger');
assert(settingsAccordion.includes('rounded-2xl border border-slate-200 bg-white shadow-sm'), 'Settings cards must share the same white/border/radius/shadow design system');
assert(settingsAccordion.includes('ChevronDown'), 'Settings cards must use the shared chevron icon');
assert(settingsAccordion.includes('data-open={open}') && settingsAccordion.includes('hnl-disclosure-chevron') && hnlThemeCss.includes('.hnl-disclosure-chevron[data-open="true"]'), 'Settings chevron must follow shared sheet open state');
assert(settingsAccordion.includes('duration-200 ease-out'), 'Settings open/close affordance must use one transition timing');
assert(settingsAccordion.includes("import { SettingsFeatureSheet } from './SettingsFeatureSheet';"), 'Settings cards must delegate sheet chrome to SettingsFeatureSheet');
assert(settingsAccordion.includes('<SettingsFeatureSheet'), 'Settings cards must render through SettingsFeatureSheet');
assert(settingsAccordion.includes("lazy = false"), 'Shared Settings entry must support lazy heavy content');

assert(featureSheet.includes('createPortal'), 'SettingsFeatureSheet must render through a body portal');
assert(featureSheet.includes('data-hnl-settings-sheet-backdrop'), 'Shared feature sheet backdrop contract missing');
assert(featureSheet.includes('data-hnl-settings-sheet={sheetKey}'), 'Shared feature sheet dialog contract missing');
assert(featureSheet.includes('role="dialog"') && featureSheet.includes('aria-modal="true"'), 'Shared feature sheet accessibility dialog contract missing');
assert(featureSheet.includes('fixed inset-x-0 bottom-0 top-[8dvh]'), 'Shared feature sheet must use the rounded mobile viewport geometry');
assert(featureSheet.includes("document.body.style.overflow = 'hidden'"), 'Shared feature sheet must lock background scroll while open');
assert(featureSheet.includes("window.addEventListener('popstate'"), 'Shared feature sheet Android/browser Back behavior missing');
assert(featureSheet.includes("event.key !== 'Escape'"), 'Shared feature sheet Escape close behavior missing');
assert(featureSheet.includes('window.history.pushState'), 'Shared feature sheet history marker behavior missing');
assert(featureSheet.includes('flushSync'), 'Shared feature sheet Back close must synchronously remove stale backdrop interception');
assert(featureSheet.includes('env(safe-area-inset-bottom'), 'Shared feature sheet Android safe-area padding missing');
assert(featureSheet.includes('rounded-xl bg-indigo-50 p-2') && featureSheet.includes('h-5 w-5'), 'Shared feature sheet header icon must match the Material Norm 36px/20px title-icon contract');
assert(featureSheet.includes('lg:bottom-[5dvh]') && featureSheet.includes('lg:top-[5dvh]') && featureSheet.includes('lg:rounded-[28px]'), 'Shared feature sheet desktop layout must keep visible top/bottom margins and four rounded corners');
assert(featureSheet.includes('data-hnl-settings-sheet-scrollbody') && featureSheet.includes('scroll-pb-6'), 'Shared feature sheet must expose an independently scrollable body that can reach the final content');
assert(featureSheet.includes('px-7'), 'Shared feature sheet mobile padding must stay at 28px');
assert(featureSheet.includes('text-[17px] font-semibold'), 'Shared feature sheet title must use compact medium-weight typography');
assert(featureSheet.includes('<X className="h-6 w-6"'), 'Shared feature sheet close affordance must be the icon-only X');
assert(!featureSheet.includes('rounded-full border border-slate-200 bg-white'), 'Shared feature sheet X must not regress to a large circular button');

const warehouse = read('src/components/WarehouseTab.tsx');
const materialNormModal = read('src/components/MaterialNormModal.tsx');
const crewFormUi = read('src/components/CrewTabBase.tsx');
const workVolumeCreateUi = read('src/components/WorkVolumeTab.tsx');
const equipmentFormUi = read('src/components/EquipmentCatalogPanel.tsx');
assert(materialNormModal.includes('max-w-5xl') && materialNormModal.includes('max-w-3xl')
  && materialNormModal.includes("'Tạo định mức mới'"), 'Material Norm desktop editor must use unified wide modal with readable centered form');
assert(crewFormUi.includes('triggerLabel="Thêm đội"') && crewFormUi.includes("'Thêm đội'") 
  && !crewFormUi.includes('Thêm Đội Thi Công Mới'), 'Crew directory action must use concise Thêm đội label');
assert(crewFormUi.includes("submitter?.value === 'continue'") && crewFormUi.includes('Lưu &amp; thêm tiếp')
  && crewFormUi.includes("'Lưu & đóng'") && crewFormUi.includes("'Lưu thay đổi'"),
  'Daily crew edit/new form must support Save-and-continue or Save-and-close safely');
assert(crewFormUi.includes("setActiveLogEntityId(createEntityId('crew'))")
  && crewFormUi.includes('key={activeLogEntityId}')
  && crewFormUi.includes("setFloorWorks([])") && crewFormUi.includes("setNotes('')"),
  'Save-and-continue must isolate fresh entity/photos and clear prior log work');
assert(workVolumeCreateUi.includes("'Tạo hạng mục mới'") && equipmentFormUi.includes("'Tạo thiết bị mới'"),
  'Dialog create titles must match Add Source menu semantics');

assert(warehouse.includes('<DataManagementMenu'), 'Warehouse must use the shared Data Management menu');
assert(materialNormModal.includes('<AddSourceMenu') && materialNormModal.includes('triggerLabel="Thêm định mức"') && materialNormModal.includes('Lưu & thêm tiếp') && materialNormModal.includes('value="continue"'), 'Material Norm Add must use the shared Add Source menu and retain save-and-continue multi-entry flow');
assert(materialNormModal.includes('bg-slate-100 text-slate-700 border border-slate-200') && !materialNormModal.includes('bg-emerald-100 text-emerald-800 text-[10px] font-bold rounded-md'), 'Material work-category tags must stay neutral, not success-green');
assert(materialNormModal.includes('const materialCategoryOptions = React.useMemo') && materialNormModal.includes('activeMaterialNorms') && materialNormModal.includes('categoriesInUse.forEach((cat) => options.add(cat))') && materialNormModal.includes('{materialCategoryOptions.map((cat) => (') && materialNormModal.includes('if (materialCategoryOptions.includes(norm.category))'), 'Saved custom material categories must reappear in the Material Norm category dropdown and edit flow');
assert(materialNormModal.includes('Nhu cầu vật tư theo định mức') && materialNormModal.includes('Khối lượng kế hoạch hạng mục × Định mức riêng/chung') && !materialNormModal.includes('>Khối lượng định mức</label>'), 'Material Norm auto-calculated quantity must be labeled as material demand, distinct from planned work quantity');
assert(materialNormModal.includes("{ key: 'quotaQuantity', label: 'Nhu cầu định mức', kind: 'number' }") && !materialNormModal.includes('Định mức tổng kế hoạch'), 'Material Norm quick sort must use the same Nhu cầu định mức terminology as Warehouse.');
assert(materialNormModal.includes('Chủng loại vật tư công trình *') && !materialNormModal.includes('Chủng Loại Vật Tư Công Trình *'), 'Material Norm category form label must use Vietnamese sentence case');
assert(
  materialNormModal.includes('Định mức vật tư / đơn vị (không bắt buộc)')
  && materialNormModal.includes('Hạng mục thi công áp dụng *')
  && !materialNormModal.includes('Liên kết hạng mục thi công căn / phòng *'),
  'Material Norm form must use explicit material-norm and applicable-work-category terminology',
);
assert(warehouse.includes('onImportFile={hasImportAccess ? handleFileChangeExcel : undefined}'), 'Warehouse Excel menu must hide import when the current role cannot import');
assert(!warehouse.includes('<span>Chỉ ADMIN được nhập</span>'), 'Warehouse must hide unavailable bulk-import action instead of rendering a disabled ADMIN-only placeholder');
assert(warehouse.includes('exportLabel="Xuất dữ liệu Kho để chỉnh sửa"'), 'Warehouse Excel export must keep the agreed editing-oriented label');
assert(warehouse.includes('aria-controls="material-need-details"'), 'Material Need row trigger missing');
assert(warehouse.includes('role="button"'), 'Material Need heading row must be tappable');
assert(warehouse.includes('Gợi ý vật tư tổng hợp'), 'Material Need summary card missing');
assert(warehouse.includes("import { SettingsFeatureSheet } from './SettingsFeatureSheet';"), 'Material Need must use the same SettingsFeatureSheet shell as Settings');
assert(warehouse.includes('sheetKey="material-need-details"'), 'Material Need shared sheet key missing');
assert(
  warehouse.includes('description={normalizedStructureConfig.enabled ?')
  && warehouse.includes("'Theo tầng · Theo căn · Theo hạng mục đã khai · Theo đội'"),
  'Material Need shared sheet subtitle must retain the legacy fallback and add Khu/Khối only when enabled'
);
assert(warehouse.includes('icon={PackageSearch}'), 'Material Need shared sheet icon contract missing');
assert(warehouse.includes('materialNeedRoomIds') && warehouse.includes('roomIds: materialNeedRoomIds'), 'Material Need multi-room filter contract missing');
assert(warehouse.includes('materialNeedWorkCategoryIds') && warehouse.includes('workCategoryIds: materialNeedWorkCategoryIds'), 'Material Need declared work-category filter contract missing');
const materialNeedSortStart = warehouse.indexOf('<QuickSortBar<MaterialNeedSortKey>');
const materialNeedSortEnd = warehouse.indexOf('/>', materialNeedSortStart);
assert(materialNeedSortStart >= 0 && materialNeedSortEnd > materialNeedSortStart, 'Cannot isolate Material Need QuickSortBar');
const materialNeedSortBlock = warehouse.slice(materialNeedSortStart, materialNeedSortEnd + 2);
assert(materialNeedSortBlock.includes("{ key: 'material', label: 'Vật tư', kind: 'alpha', defaultOrder: 'asc' }") && materialNeedSortBlock.includes("{ key: 'category', label: 'Chủng loại vật tư', kind: 'alpha', defaultOrder: 'asc' }") && materialNeedSortBlock.includes("{ key: 'remaining', label: 'Còn cần theo phạm vi', kind: 'number', defaultOrder: 'desc' }") && materialNeedSortBlock.includes("{ key: 'deficit', label: 'Thiếu', kind: 'number', defaultOrder: 'desc' }") && materialNeedSortBlock.includes("{ key: 'stock', label: 'Tồn kho', kind: 'number', defaultOrder: 'desc' }") && materialNeedSortBlock.includes("setMaterialNeedSortBy('default'); setMaterialNeedSortOrder('asc')"), 'Material Need QuickSortBar must use intrinsic need-line semantics: Vật tư · Chủng loại vật tư · Còn cần theo phạm vi · Thiếu · Tồn kho · Mặc định');
assert(!materialNeedSortBlock.includes("key: 'date'") && !materialNeedSortBlock.includes("label: 'Ngày'") && !materialNeedSortBlock.includes("key: 'location'") && !materialNeedSortBlock.includes("label: 'Vị trí / Tầng'") && !materialNeedSortBlock.includes("key: 'handler'") && !materialNeedSortBlock.includes("label: 'Người thực hiện'") && !materialNeedSortBlock.includes("label: 'Mới nhất'"), 'Material Need must not sort aggregate need rows by unrelated warehouse transaction date/location/handler/latest metadata');
assert(!warehouse.includes('<ExpandCollapseButton'), 'Material Need must not activate the legacy custom floating-sheet implementation');
assert(warehouse.includes('defaultHandler?: string;') && warehouse.includes("defaultHandler = ''"), 'Warehouse still accepts project engineer only for legacy spreadsheet defaults.');
assert(warehouse.includes('accountHandlerName?: string;') && warehouse.includes("accountHandlerName = ''"), 'Warehouse must accept the active signed-in account as editable voucher handler default.');
assert(warehouse.includes('materialPickerSearch') && warehouse.includes('filteredMaterialNorms'), 'Warehouse create flow must provide searchable material selection.');
assert(warehouse.includes('Tìm vật tư theo tên, chủng loại hoặc đơn vị...') && warehouse.includes('Tìm thiết bị...'), 'Warehouse material/equipment search placeholders must use the current category terminology.');
assert(warehouse.includes('normalizeMaterialSearch') && warehouse.includes(".normalize('NFD')"), 'Warehouse material search must ignore Vietnamese accents/case.');
assert(warehouse.includes('filteredMaterialNorms.slice(0, 20).map') && warehouse.includes('onClick={() => {') && warehouse.includes("setMaterialPickerSearch('');"), 'Warehouse material search must render clickable autocomplete results instead of only filtering a native select.');
assert(warehouse.includes('Lưu & thêm tiếp') && warehouse.includes("value=\"continue\""), 'Warehouse create flow must support save-and-continue multi-item entry.');
assert(warehouse.includes('Vị trí kho / tầng <span className="font-medium text-slate-400">(không bắt buộc)</span>'), 'Warehouse location is visibly optional and must not silently block submit.');
assert(warehouse.includes('Người Giao / Nhận <span className="font-medium text-slate-400">(không bắt buộc)</span>'), 'Warehouse handler is visibly optional when no responsible engineer is configured.');
assert(warehouse.includes('location: location.trim()') && warehouse.includes('handler: handler.trim()'), 'Warehouse optional text fields are normalized before persistence.');
assert(warehouse.includes('const keepOpen = !editingInventory'), 'Warehouse save-and-continue must keep one create session open.');
assert(!warehouse.includes("useState('Kho Tầng 1')"), 'Warehouse must not hard-code Kho Tầng 1 as a fake location default.');
assert(!warehouse.includes("useState('Nguyễn Văn Hùng (Thủ kho)')"), 'Warehouse must not hard-code a fake warehouse handler.');
assert(warehouse.includes("row['handler'] || defaultHandler || ''"), 'Warehouse Excel import must fall back to the configured project engineer, not a fake keeper.');
assert(appSource.includes('defaultHandler={inspectorName}'), 'App retains Kỹ sư phụ trách only as the legacy import fallback.');
assert(appSource.includes('accountHandlerName={resolveVerifiedIdentityLabel(') && appSource.includes('getCurrentRealFirebaseUser(),'), 'New warehouse voucher names must derive from active Firebase identity, not project metadata.');
assert(warehouse.includes("setHandler(String(accountHandlerName || '').trim())"), 'Create form must prefill an editable account handler name.');
assert(warehouse.includes("setHandler(item.handler || '');"), 'Edit form must preserve the historical handler without overwriting it from login.');


const config = read('src/components/GoogleConfigTab.tsx');
assert(config.includes('title="Trung tâm đồng bộ & sao lưu"'), 'Settings Sync Center title missing');
assert(config.includes('description="Đồng bộ dữ liệu · R2/ảnh · sao lưu · khôi phục và đối chiếu dữ liệu."'), 'Settings Sync Center description missing');
assert(config.includes('id="sync-backup-card"'), 'Sync Center needs a stable Settings navigation id');
assert(config.includes('id="system-sync-card"'), 'Health Center needs a stable navigation id');
assert(config.includes('id="trash-recovery-card"'), 'Trash/history card needs a stable navigation id');
assert((config.match(/<SettingsAccordionCard/g) || []).length === 9, 'Settings must retain the eight original cards plus the DEV-only system push card');
assert(/\{APP_ENVIRONMENT === 'DEV' && <SettingsAccordionCard id="system-push-preferences"[\s\S]*?<PushPreferencesCard projectId=\{activeProjectId \|\| ''\}\/>\s*<\/SettingsAccordionCard>\}/.test(config),'System push uses the shared settings sheet, scoped to DEV, with active project');
for(const id of ['sync-backup-card','project-photo-library','system-sync-card','catalog-template-manager-card','formatting-settings-card','image-quality-card','trash-recovery-card','user-guide-center-card'])assert(config.includes('id="'+id+'"'),'Original settings card retained '+id);
assert(config.includes('id="project-photo-library"') && config.includes('photoLibraryAccessUid && activeProjectId') && config.includes('lazy unmountOnClose'), 'Photo library must be scoped and lazy');
assert(config.includes('id="user-guide-center-card"') && config.includes('title="Hướng dẫn sử dụng & Trợ giúp"'), 'Settings must keep the read-only guide entry');
assert(config.indexOf('id="user-guide-center-card"') > config.indexOf('id="trash-recovery-card"'), 'Settings must place the user guide after Trash as the final section for PC and mobile');
assert(config.includes('syncCenterContent'), 'Sync Center must reuse the existing ProjectManager business engine inside the Settings sheet');
assert(!config.includes('>Trạng thái đồng bộ</div>'), 'Sync Center must not duplicate sync diagnostics already shown in HNL Health Center');
assert(!config.includes('bg-emerald-50/70 p-4 text-left'), 'Old green Sync Center banner styling must be removed');
assert(config.includes('Chất lượng ảnh & dung lượng'), 'Image quality Settings entry missing');
assert(config.includes('title="Thùng rác"'), 'Trash Settings entry missing');
assert(config.includes('Khôi phục hoặc dọn mục đã xóa.'), 'Trash notes must be short and clear');
assert(config.includes('confirmAsync(\'Dọn các mục trong Thùng rác?'), 'Trash bulk confirm must use the shared dialog');
assert(!config.includes('metadata chung ước tính') && !config.includes('tombstone dữ liệu'), 'Trash notes must not show technical terms');
assert(config.includes('className="text-[11px] font-bold leading-4 text-slate-800 break-words"'), 'Trash item titles must preserve 11px typography and wrap without truncation');
const deletedVoucher = read('src/components/WarehouseDeletedVoucherRecovery.tsx');
assert(/lịch sử (?:kho )?và ảnh hiện vẫn được giữ\./i.test(deletedVoucher) && !deletedVoucher.includes('ảnh R2'), 'Warehouse trash must state actual deletion behavior in plain Vietnamese');
assert(deletedVoucher.includes('text-[10px] leading-4 text-amber-800'), 'Warehouse trash hints must match 10px image-quality descriptions');
assert(config.includes('text-[10px] leading-4 text-slate-500') && config.includes('text-[11px] font-bold leading-4 text-slate-800'), 'Trash body labels/notes must match the image quality 10px/11px typography');
const deletedEquipment = read('src/components/EquipmentDeletedCatalogRecovery.tsx');
for (const ui of [config, deletedVoucher, deletedEquipment]) {
  assert(/className="[^"]*min-h-10[^"]*bg-emerald-600[^"]*text-xs[^"]*"/.test(ui), 'Trash restore buttons retain 40px minimum tap targets and readable 12px captions');
  assert(/className="[^"]*min-h-10[^"]*border-rose-200[^"]*text-xs[^"]*"/.test(ui), 'Trash discard buttons retain 40px minimum tap targets and readable 12px captions');
  assert(/data-hnl-trash-actions="true" className="grid min-w-0 grid-cols-2 gap-2/.test(ui), 'Trash actions keep two equal-width columns');
}
assert(config.includes("title={t('formatting_settings')}"), 'Number/date formatting Settings entry missing');
assert(config.includes('id="catalog-template-manager-card"') && config.includes('title="Quản lý mẫu"') && config.includes('<CatalogTemplateManager onDirtyChange={setCatalogDraftDirty} />'), 'Settings must expose the personal catalog template manager');
const templateManagerUi = read('src/components/CatalogTemplateManager.tsx');
assert(templateManagerUi.includes("id: 'teams'") && templateManagerUi.includes("id: 'workVolumes'") && templateManagerUi.includes("id: 'materialNorms'") && templateManagerUi.includes("id: 'materials'") && templateManagerUi.includes("id: 'equipment'"), 'Template manager must cover teams, work items, material norms, materials, and equipment');
assert(templateManagerUi.includes('Xóa đã chọn') && templateManagerUi.includes('Lưu thay đổi') && templateManagerUi.includes('Xóa mục đã chọn'), 'Template manager must support edit, single/bulk item deletion, and bulk template deletion');
assert(config.includes("label: 'Ngoại tuyến'") && config.includes("label: 'Đang đồng bộ'") && config.includes("label: 'Cần đồng bộ'") && config.includes("label: 'Đã đồng bộ'"), 'Sync Center status badge states are incomplete');
assert(config.includes('title="Trung tâm kiểm tra dữ liệu (Health Center)"') && !config.includes('title="HNL Health Center"'), 'Health Center title must be user-facing Vietnamese while retaining the technical name in parentheses');
assert(config.includes("syncDiagnostics.online === false ? 'Ngoại tuyến' : 'Trực tuyến'") && config.includes('<b>Lỗi đồng bộ gần nhất:</b>') && config.includes('<b>Cảnh báo dự án trùng tên:</b>'), 'Settings diagnostics must use consistent Vietnamese sync wording');

const notificationCenterUi = read('src/components/NotificationCenterModal.tsx');
assert(notificationCenterUi.includes('Không có tiến độ, Checklist hoặc Defect nào thuộc bộ lọc hiện tại cần cảnh báo.') && !notificationCenterUi.includes('checklist hoặc defect'), 'Notification Center must keep Checklist/Defect business terms consistently capitalized');
const healthCenterUi = read('src/healthCenter/HealthCenterPanelBase.tsx');
assert(healthCenterUi.includes('Xem trước sửa lỗi · chưa ghi dữ liệu') && healthCenterUi.includes('Sao lưu trước sửa') && healthCenterUi.includes('Sao lưu & áp dụng sửa an toàn'), 'Health Center repair actions must use user-facing Vietnamese copy');
assert(healthCenterUi.includes('Trung tâm kiểm tra dữ liệu chỉ chạy sau khi quyền dự án đã được xác minh.') && !healthCenterUi.includes('Repair Preview · chưa ghi dữ liệu') && !healthCenterUi.includes('> Backup trước sửa</button>'), 'Health Center must not regress to mixed English repair copy');
assert(healthCenterUi.includes('Sao chép chẩn đoán') && healthCenterUi.includes('<b>Bằng chứng:</b>') && healthCenterUi.includes('bản ghi đã quét'), 'Health Center export/share UI must use Vietnamese wording');
assert(!healthCenterUi.includes('Copy chẩn đoán') && !healthCenterUi.includes('<b>Evidence:</b>') && !healthCenterUi.includes('record đã quét'), 'Health Center must not regress to Copy/Evidence/record wording');

const appSourceForInlineSync = read('src/App.tsx');
assert(appSourceForInlineSync.includes('syncCenterContent={('), 'App must inject the existing Sync Center engine into Settings');
assert(appSourceForInlineSync.includes('<ProjectManagerModal') && appSourceForInlineSync.includes('inline'), 'App must render ProjectManager business content in inline mode inside the shared Settings feature sheet');

const defectUi = read('src/components/FloorPlanDefectTab.tsx');
assert(!defectUi.includes('label="📷 Ảnh Báo Lỗi Ban Đầu (Trước Sửa)"'), 'Defect before-photo label must not duplicate the camera icon with an emoji');
assert(!defectUi.includes('label="🛠️ Ảnh Bằng Chứng Sau Khi Sửa (Tùy Chọn)"'), 'Defect after-photo label must not duplicate picker iconography with an emoji');
assert((defectUi.match(/label="Ảnh Báo Lỗi Ban Đầu \(Trước Sửa\)"/g) || []).length >= 2, 'Defect before-photo label must remain available in create/detail flows');
assert((defectUi.match(/label="Ảnh Bằng Chứng Sau Khi Sửa \(Tùy Chọn\)"/g) || []).length >= 2, 'Defect after-photo label must remain available in create/detail flows');
assert((defectUi.match(/bg-indigo-600 text-white font-black shadow-sm ring-2 ring-indigo-300/g) || []).length >= 6, 'Floor-plan generic drawing selection must use tokenized HNL primary in normal + fullscreen toolbars');
assert(!defectUi.includes("bg-amber-500 text-slate-950 font-black shadow-sm ring-2 ring-amber-300") && !defectUi.includes("bg-amber-500 text-slate-950 font-black scale-105 shadow-sm"), 'Floor-plan generic draw selection must not use warning amber');
assert(defectUi.includes("roomColorMode === 'palette' ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-800 border border-slate-300'") && defectUi.includes('renderMapDisplaySettings(false)') && defectUi.includes('renderMapDisplayControls(true)'), 'Shared floor-plan display mode must use HNL primary/neutral colors in ordinary and fullscreen menus');
assert(defectUi.includes("showTextOverlay ? 'bg-indigo-600 text-white'") && !defectUi.includes("showTextOverlay ? 'bg-emerald-600'"), 'Shared floor-plan text mode must use HNL primary instead of success green');
assert((defectUi.match(/min-h-9/g) || []).length >= 9 && defectUi.includes('className="h-9 w-9 inline-flex') && defectUi.includes('className="h-9 max-w-[150px]'), 'Fullscreen floor-plan controls must keep >=36px touch targets');
assert(defectUi.includes('min-h-9 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700') && !defectUi.includes('bg-rose-600/90 hover:bg-rose-600'), 'Fullscreen Thu Nhỏ action must be neutral, not destructive rose');
assert(defectUi.includes("isRoomPinPlacementMode") && defectUi.includes("? 'bg-indigo-600 hover:bg-indigo-700 text-white ring-2 ring-indigo-200'") && defectUi.includes("? 'bg-indigo-600 hover:bg-indigo-700 text-white ring-2 ring-indigo-300'"), 'Add Room must be neutral while idle and HNL primary only while armed');

assert(!defectUi.includes('✓ Bắt Đầu Cấu Hình'), 'Floor-plan action must not show a second check symbol beside the Edit icon.');
assert(!defectUi.includes('<span>💡 <strong>Kéo Vẽ tự do:'), 'Freehand banner must not show a second leading symbol beside the Pencil icon.');
assert(!defectUi.includes('📐 <strong>Đang vẽ lại vùng cho căn'), 'Redraw banner must not show a second leading symbol beside its Lucide icon.');
assert(!defectUi.includes('<span>📋 Dán thường') && !defectUi.includes('<span>📝 Dán đè'), 'Paste actions must use one icon system, not Lucide plus emoji.');
const checklistUi = read('src/components/ChecklistTab.tsx');
assert(checklistUi.includes("selectedFloor === floor") && checklistUi.includes("? 'bg-indigo-600 text-white shadow-md'"), 'Checklist selected-floor chip must use HNL Blue, not success green');
const actionMenuButton = read('src/components/ActionMenuButton.tsx');
assert(actionMenuButton.includes('createPortal') && actionMenuButton.includes("placement: 'above' | 'below'") && actionMenuButton.includes('naturalHeight > bestAvailable && naturalHeight > 220'), 'Shared Action Menu must open near the pressed button and fall back to a bottom sheet only when space is insufficient');
assert(checklistUi.includes('<DataManagementMenu') && checklistUi.includes('triggerLabel="Quản lý dữ liệu"') && checklistUi.includes('exportLabel="Tải Excel để chỉnh sửa"') && checklistUi.includes('importLabel="Nhập lại từ Excel"'), 'Checklist must use the shared Data Management menu instead of two standalone Excel buttons');
assert(checklistUi.includes('flex items-center justify-end gap-2') && checklistUi.includes('Thêm tiêu chí'), 'Checklist mobile must keep Add Criterion and compact Data Management in one action cluster');
const workVolumeUi = read('src/components/WorkVolumeTab.tsx');
assert(workVolumeUi.includes("label: 'Khối lượng kế hoạch'") && workVolumeUi.includes('<span>Khối lượng kế hoạch *</span>') && !workVolumeUi.includes('<span>Khối lượng định mức *</span>'), 'Work Volume planned quantity must be labeled Khối lượng kế hoạch to avoid confusion with material norms');
assert(workVolumeUi.includes("label: 'Khối lượng thực hiện'") && workVolumeUi.includes('<span className="truncate">Khối lượng thực hiện</span>') && !workVolumeUi.includes('Khối lượng đã làm'), 'Work Volume actual quantity must use one visible label: Khối lượng thực hiện');
assert(workVolumeUi.includes('Căn / Phòng') && !workVolumeUi.includes('Căn/Phòng'), 'Work Volume visible room terminology must use Căn / Phòng consistently');
const crewUiForPc = read('src/components/CrewTabBase.tsx');
assert(crewUiForPc.includes('statusTextStr = "Đã hoàn thành";') && !crewUiForPc.includes('statusTextStr = "Đã xong";'), 'Crew visible completion wording must match the canonical Đã hoàn thành status');
const roomHighlightUiForPc = read('src/components/RoomHighlightModal.tsx');
const photoAttachmentUiForPc = read('src/components/PhotoAttachmentPicker.tsx');
assert(
  crewUiForPc.includes('onSubmit={handleLogSubmit} className="flex min-h-0 flex-1 flex-col"') &&
  crewUiForPc.includes('data-hnl-form-content-scroll="crew-log" className="min-h-0 flex-1 overflow-y-auto overscroll-contain') &&
  crewUiForPc.includes('grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4'),
  'PC crew log must use the fourth column for Khu/Khối and keep the body scrollable inside the viewport'
);
assert(
  crewUiForPc.includes('md:col-span-2 lg:col-span-4') && crewUiForPc.includes('Quân số theo ca'),
  'PC crew shift/work blocks must span the full four-column form width'
);
assert(
  crewUiForPc.includes("const crewModalRailInsetClass = isDesktopRuntime ? 'left-[84px]' : 'left-0 lg:left-[84px]'"),
  'Crew modals must reserve the 84px desktop/EXE navigation rail instead of being covered by it'
);
assert(
  crewUiForPc.includes('max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)]')
    && crewUiForPc.includes('data-hnl-form-content-scroll="crew-log" className="min-h-0 flex-1 overflow-y-auto overscroll-contain') &&
    crewUiForPc.includes('data-hnl-pc-v35-actions="crew-save" className="flex shrink-0')
    && !crewUiForPc.includes('overflow-y-auto max-h-[80vh]'),
  'Crew add/edit modal must fit the real viewport height and scroll only its body on laptop/EXE'
);
assert(
  roomHighlightUiForPc.split('xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,1fr)]').length - 1 === 1 &&
    roomHighlightUiForPc.includes('xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]') &&
    roomHighlightUiForPc.includes('data-hnl-subitem-actions="true"') &&
    roomHighlightUiForPc.includes('xl:col-start-2 xl:row-start-4') &&
    roomHighlightUiForPc.includes('Tiến độ · Nghiệm thu · Hạn hoàn thành') &&
    roomHighlightUiForPc.includes('data-hnl-room-pc-status-column="true"'),
  'PC/laptop room inspection must use two aligned columns with progress, acceptance, and deadline stacked on the right'
);
assert(
  roomHighlightUiForPc.includes('data-hnl-sub-quantity-group="true"') &&
    roomHighlightUiForPc.includes('data-hnl-sub-team-group="true"') &&
    roomHighlightUiForPc.indexOf('data-hnl-sub-quantity-group="true"') < roomHighlightUiForPc.indexOf('data-hnl-sub-team-group="true"') &&
    roomHighlightUiForPc.indexOf('data-hnl-sub-unit-spacing="true"') < roomHighlightUiForPc.indexOf('data-hnl-sub-team-group="true"') &&
    roomHighlightUiForPc.indexOf('data-hnl-sub-team-group="true"') < roomHighlightUiForPc.indexOf('data-hnl-room-team-contact-row="true"') &&
    roomHighlightUiForPc.includes('Hạng mục con &amp; đội thi công') &&
    roomHighlightUiForPc.includes('data-hnl-room-team-contact-row="true"'),
  'Room inspection must separate quantity and unit from the team selector, and keep a compact team/contact row on PC'
);
assert(
  roomHighlightUiForPc.includes('order-2 flex justify-end xl:shrink-0') &&
    roomHighlightUiForPc.includes('order-1 w-full min-w-0 xl:flex-1'),
  'Contact must be right of the full-width team selector on PC while keeping the existing mobile vertical order'
);

assert(
  roomHighlightUiForPc.includes('data-hnl-room-category-inline-actions="true"') &&
    roomHighlightUiForPc.includes('data-hnl-room-add-subitem-inline="true"') &&
    roomHighlightUiForPc.indexOf('data-hnl-room-add-subitem-inline="true"') > roomHighlightUiForPc.indexOf('Interactive Input Volume directly in the list') &&
    roomHighlightUiForPc.includes('hidden lg:inline-flex px-3 py-1.5') &&
    roomHighlightUiForPc.includes('data-hnl-room-add-subitem-mobile="true"') &&
    roomHighlightUiForPc.includes('lg:hidden w-full lg:w-auto'),
  'Add-subitem action must be right of main volume on PC, while mobile keeps its separate button'
);
assert(
  roomHighlightUiForPc.includes('data-hnl-room-category-title-row="true"') &&
    roomHighlightUiForPc.includes('xl:w-auto xl:flex-1 xl:min-w-0') &&
    roomHighlightUiForPc.includes('data-hnl-room-category-inline-actions="true"'),
  'On PC, main work category must be on the left with Add-subitem and main quantity to its right'
);
assert(
  roomHighlightUiForPc.includes('data-hnl-room-preset-inline-row="true"') &&
    roomHighlightUiForPc.includes('lg:flex-row lg:items-center') &&
    roomHighlightUiForPc.includes('w-full lg:w-auto px-3 py-2 bg-indigo-600'),
  'Nạp thêm vào căn này must be right of the preset selection on PC while mobile stacks cleanly'
);
assert(
  !roomHighlightUiForPc.includes('data-hnl-room-name-color-row="true"') &&
    roomHighlightUiForPc.includes('Custom Highlight Color Option (Collapsible)') &&
    roomHighlightUiForPc.includes('className="bg-slate-50/90 rounded-2xl border border-slate-200 overflow-hidden"') &&
    !roomHighlightUiForPc.includes('lg:w-[250px] lg:shrink-0'),
  'Room color control must return below the name at full width, matching the original PC and mobile layout'
);
assert(
  roomHighlightUiForPc.includes('data-hnl-room-work-categories="true"') &&
    roomHighlightUiForPc.includes('<span>Hạng mục thi công ({subItems.length})</span>') &&
    roomHighlightUiForPc.includes('<span>Thêm vào phòng</span>') &&
    roomHighlightUiForPc.includes('<span>Chọn tất cả ({subItems.length})</span>') &&
    roomHighlightUiForPc.includes('className="sr-only">Chọn hạng mục thi công</label>') &&
    !roomHighlightUiForPc.includes('Nạp hạng mục') &&
    !roomHighlightUiForPc.includes('Chọn mẫu') &&
    !roomHighlightUiForPc.includes('hidden lg:inline">Nạp hạng mục thi công</span>') &&
    !roomHighlightUiForPc.includes('lg:hidden text-[11px] text-indigo-700/90 font-medium') &&
    !roomHighlightUiForPc.includes('lg:hidden text-[10.5px] text-slate-500 font-medium'),
  'Room controls must use the same concise copy on PC/mobile without mobile-only long notes'
);
assert(
  roomHighlightUiForPc.includes('data-hnl-room-work-categories="true"') &&
    roomHighlightUiForPc.includes('flex items-center gap-2 border-b border-slate-200 pb-2') &&
    roomHighlightUiForPc.includes('p-1.5 bg-indigo-600 text-white rounded-lg shrink-0 shadow-2xs'),
  'Unified work category heading and ListChecks icon must align on PC and mobile'
);
assert(workVolumeUi.includes('lg:max-w-[1100px]') && workVolumeUi.includes('left-0 lg:left-[84px]'), 'Work Volume editor must use desktop width while reserving the left rail');
assert(warehouse.includes('lg:max-w-[1100px]') && warehouse.includes('left-0 lg:left-[84px]'), 'Warehouse editor must use desktop width while reserving the left rail');
assert(roomHighlightUiForPc.includes('lg:max-w-[1200px]') && roomHighlightUiForPc.includes('left-0 lg:left-[84px]'), 'Room inspection editor must use the wide desktop/EXE sheet without covering the navigation rail');
assert(defectUi.includes('title="Sửa tên / Nhân bản / Xóa"') && defectUi.includes('Mặt bằng</span>'), 'Floor manager must keep the fixed overflow actions and show a safe thumbnail fallback');
assert(defectUi.includes('Tầng chưa gán nhóm hiển thị tại') && !defectUi.includes('Khu/Khối mặc định cho tầng chưa phân nhóm') && !defectUi.includes('legacy chưa có <code>structureGroupId</code>'), 'Floor manager must hide the default-group control when grouping is off and avoid technical legacy wording in the UI');

assert((defectUi.match(/grid grid-cols-1 lg:grid-cols-2 gap-3 items-start/g) || []).length >= 2, 'PC/laptop floor-plan room and defect lists must use two columns while mobile stays one column');
assert((crewUiForPc.match(/grid grid-cols-1 lg:grid-cols-2 gap-3 items-start/g) || []).length >= 2, 'PC/laptop crew daily logs and team room cards must use two columns while mobile stays one column');
assert(crewUiForPc.includes('grid grid-cols-1 lg:grid-cols-2 gap-3 items-stretch'), 'Team directory paired cards must stretch to equal height on PC/laptop/EXE');
assert(crewUiForPc.includes('h-full flex flex-col bg-white border border-slate-200') && crewUiForPc.includes('className="mt-auto pt-3" data-hnl-team-statistics-action="true"') && crewUiForPc.includes('className="inline-flex w-full sm:w-auto sm:max-w-full items-center justify-center gap-2 bg-slate-900'), 'Team directory statistics button must stay at the card bottom with at least 12px above the contact row on desktop and mobile');
assert(crewUiForPc.split('grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-start').length - 1 >= 2, 'PC/laptop Team Info defect and work-log lists must use two columns while mobile/APK stays one column');
assert(crewUiForPc.includes('hidden 2xl:grid 2xl:grid-cols-2 gap-2 border-b'), 'Team Info overview widgets must stay hidden on ordinary laptop/EXE widths so tabs are not pushed below the fold');
assert(!crewUiForPc.includes('Lọc đội theo ${normalizedStructureConfig.label}'), 'Team directory must not show the redundant Khu/Khối selector on web/mobile/APK');
assert(!crewUiForPc.includes('aria-label={`Lọc quân số theo ${normalizedStructureConfig.label}`}'), 'Crew daily view must not expose a global Khu/Khối filter');
assert(crewUiForPc.includes("const selectedStructureGroupId = 'all';"), 'Crew stats and reports must stay project-wide after hiding the global Khu/Khối filter');
assert(crewUiForPc.includes("{ key: 'structure', label: normalizedStructureConfig.enabled ? normalizedStructureConfig.label : 'Khu/Khối', kind: 'alpha' }"), 'Team Quick Sort must retain Khu/Khối ordering when the team list reaches the six-item threshold');
assert(warehouse.includes('grid grid-cols-1 lg:grid-cols-2 gap-3 items-start'), 'PC/laptop warehouse transaction history must use two columns while mobile stays one column');
assert(workVolumeUi.includes('grid grid-cols-1 lg:grid-cols-2 gap-3 items-start'), 'PC/laptop work-volume cards must use two columns while mobile stays one column');
assert(workVolumeUi.includes('h-6 text-slate-700 font-bold mb-1 flex items-center') && workVolumeUi.includes('min-h-11 border border-slate-200 rounded-xl'), 'PC/laptop Work Volume floor and category fields must align to the same label/control row height');
assert(
  warehouse.indexOf('{/* Material / Equipment Search + Select */}', warehouse.indexOf('{/* Type Toggle */}')) > warehouse.indexOf('{/* Type Toggle */}') &&
  warehouse.indexOf('{/* Material / Equipment Search + Select */}', warehouse.indexOf('{/* Type Toggle */}')) < warehouse.indexOf("{type === 'out' && (", warehouse.indexOf('{/* Type Toggle */}')) &&
  warehouse.includes('space-y-1.5 lg:col-span-6') &&
  warehouse.includes('grid grid-cols-1 lg:grid-cols-2 gap-3 items-end'),
  'Warehouse material/equipment search and selector must sit directly below receipt type in one aligned desktop row'
);
assert((warehouse.includes('title="Danh mục kho"') || warehouse.includes("'Chi tiết nhập kho' : 'Chi tiết xuất kho') : 'Danh mục kho'")) && warehouse.includes("(['material', 'equipment'] as InventoryItemKind[]).map"), 'Warehouse must expose the combined Danh mục kho view with separate Vật tư/Thiết bị tabs without renaming material norms');
assert(warehouse.includes('warehouseCatalogStockRows') && warehouse.includes('totalIn: Number(summary?.totalIn || 0)') && warehouse.includes("normQuantity: expectedKind === 'material' ? Number(summary?.normQuantity || 0) : null") && warehouse.includes('currentStock: Number(summary?.currentStock || 0)'), 'Danh mục kho must derive Nhập/Xuất/Định mức/Tồn read-only from the existing warehouse ledger/norm summaries');
assert(warehouse.includes('Nhu cầu vật tư theo định mức') && warehouse.includes("warehouseCatalogTab === 'material' && <td className=\"px-2 py-0 text-right font-semibold text-indigo-700\">{formatDecimal(item.normQuantity || 0)}</td>") && warehouse.includes("catalogStockFormulas:warehouseCatalogTab === 'material'"), 'Danh mục kho must show planned norm for materials only; equipment report must not have material-norm formulas');
assert(warehouse.includes('<th scope="col" className="px-2 py-0 text-right">Tồn kho</th>') && warehouse.includes('formatDecimal(item.currentStock)'), 'Danh mục kho must show current stock on both desktop and mobile layouts');
assert(warehouse.includes('data-hnl-warehouse-catalog-table="auto-width"') && warehouse.includes('w-max min-w-full table-auto whitespace-nowrap') && warehouse.includes("colSpan={warehouseCatalogTab === 'material' ? 9 : 7}"), 'Danh mục kho must retain original 8 material / 6 equipment business columns plus STT with mobile scrolling; kg/ĐVT stays in metadata and order.');
assert(warehouse.includes('onClick={() => openEditInventory(item)}') && warehouse.includes('title={`Sửa phiếu ${item.type'), 'Voucher edit action must keep its behavior and object-aware tooltip');
assert(warehouse.includes('onClick={() => setDeletingInventoryTarget(item)}') && warehouse.includes('title={`Xóa phiếu ${item.type'), 'Voucher delete action must keep its behavior and object-aware tooltip');

assert(warehouse.includes('Tổng hợp vật tư và thiết bị theo nhập, xuất, tồn kho; vật tư còn có thông tin nhu cầu theo định mức.'), 'Danh mục kho subtitle must explain material/equipment stock data without implying equipment has a norm.');
assert(warehouse.includes('text-[11px] font-bold text-slate-600') && !warehouse.includes('font-extrabold uppercase tracking-wide text-slate-500'), 'Danh mục kho table headings must use sentence case instead of forced uppercase.');
assert(warehouse.includes("'Nhập kho' : 'Xuất kho'") && warehouse.includes("item.itemKind === 'equipment' ? 'Thiết bị'") && warehouse.includes("> Nhập kho") && warehouse.includes("> Xuất kho"), 'Warehouse visible status labels must use sentence case consistently.');
assert(warehouse.includes('QuickSortBar<WarehouseCatalogSortKey>') && warehouse.includes("{ key: 'totalIn', label: 'Nhập', kind: 'number', defaultOrder: 'desc' }") && warehouse.includes("{ key: 'currentStock', label: 'Tồn kho', kind: 'number', defaultOrder: 'desc' }"), 'Danh mục kho must provide quick sorting for name and ledger-derived stock columns.');
assert(warehouse.includes("{ key: 'category', label: warehouseCatalogTab === 'equipment' ? 'Nhóm thiết bị' : 'Chủng loại vật tư', kind: 'alpha', defaultOrder: 'asc' }") && warehouse.includes("{ key: 'unit', label: 'ĐVT', kind: 'alpha', defaultOrder: 'asc' }"), 'Danh mục kho must use Chủng loại vật tư for material category while using Nhóm thiết bị for equipment.');
assert(warehouse.includes('data-hnl-warehouse-catalog-table="auto-width"') && warehouse.includes('w-max min-w-full table-auto whitespace-nowrap') && warehouse.includes("<th scope=\"col\" className=\"px-2 py-0 text-left\">{warehouseCatalogTab === 'equipment' ? 'Nhóm thiết bị' : 'Chủng loại vật tư'}</th>"), 'Danh mục kho must keep category, unit, Nhập, Xuất, Nhu cầu định mức and Tồn kho aligned with explicit Chủng loại vật tư / Nhóm thiết bị terminology.');
assert(warehouse.includes("warehouseCatalogTab === 'material'") && warehouse.includes("key: 'normQuantity' as const"), 'Danh mục kho must expose norm sorting only for materials.');
assert(warehouse.includes("{ key: 'unit', label: 'ĐVT', kind: 'alpha', defaultOrder: 'asc' }") && warehouse.includes('<th className="px-2 py-0 text-left">Chủng loại vật tư</th><th className="px-2 py-0 text-left">ĐVT</th>'), 'Gợi ý vật tư must show Chủng loại vật tư and Unit as separate explicit columns.');
assert(warehouse.includes("{ key: 'category', label: 'Chủng loại vật tư', editable: (row) => hasNormManageAccess") && !warehouse.includes("{ key: 'category', label: 'Nhóm', editable: (row) => hasNormManageAccess"), 'Material norm quick edit must use Chủng loại vật tư instead of the ambiguous Nhóm label.');
assert(
  warehouse.includes("{ key: 'category', label: 'Chủng loại vật tư / Nhóm thiết bị', editable: false")
  && warehouse.includes("warehouseCatalogTab === 'equipment' ? 'Nhóm thiết bị' : 'Chủng loại vật tư'"),
  'Warehouse stock/catalog category labels must distinguish Chủng loại vật tư from Nhóm thiết bị'
);
assert(
  warehouse.includes('placeholder="Tìm vật tư, chủng loại vật tư, đơn vị..."')
  && warehouse.includes('placeholder="Tìm vật tư theo tên, chủng loại hoặc đơn vị..."')
  && !warehouse.includes('placeholder="Tìm vật tư, nhóm vật tư, đơn vị..."'),
  'Warehouse material searches must use Chủng loại vật tư terminology consistently'
);
assert(warehouse.includes('Tên vật tư, Chủng loại vật tư và ĐVT không được để trống.') && warehouse.includes('Tên/Chủng loại vật tư/ĐVT/ĐM chung/Nhu cầu định mức/Ghi chú'), 'Material norm validation/help text must match the Chủng loại vật tư label and Nhu cầu định mức terminology.');
assert(
  warehouse.includes("label: 'Nhu cầu định mức'")
  && warehouse.includes("label: 'Còn cần theo định mức'")
  && warehouse.includes('Nhu cầu vật tư theo định mức:')
  && !warehouse.includes('Định mức tổng kế hoạch')
  && !warehouse.includes('Còn cần theo kế hoạch')
  && !warehouse.includes('Tên/Nhóm'),
  'Warehouse must use one norm-demand terminology across quick edit, stock warnings and summary cards',
);
assert(warehouse.includes('min-w-[900px]') && warehouse.includes('{line.category}</td>') && warehouse.includes('{line.unit}</td>'), 'Gợi ý vật tư must preserve separate material category and Unit data on responsive tables.');
assert(!warehouse.includes('Danh mục &amp; tồn kho'), 'Bảng tổng tồn kho must not duplicate the Danh mục kho navigation button.');
assert(warehouse.includes('whitespace-nowrap font-bold text-slate-800') && warehouse.includes('w-max min-w-full table-auto whitespace-nowrap'), 'Danh mục kho must show complete material/equipment names instead of truncating them.');
assert(warehouse.includes("itemKind === 'equipment' ? 'Tên thiết bị' : 'Tên vật tư'"), 'Warehouse form must use dynamic Vật tư/Thiết bị labels');
assert(warehouse.includes('Thêm thiết bị mới') && warehouse.includes('Chọn thiết bị có sẵn'), 'Equipment must be reusable after first declaration without a Tên khác flow');
assert(
  warehouse.includes("itemKind === 'material' && hasNormManageAccess && !isAddingMaterial")
  && warehouse.includes('data-hnl-add-material="true"')
  && warehouse.includes('data-hnl-new-material-name="true"')
  && warehouse.includes('data-hnl-select-existing-material="true"')
  && warehouse.includes("setIsAddingMaterial(editingKind === 'material' && !matched)")
  && !warehouse.includes('Tên vật tư khác'),
  'Explicit ADMIN-only material-create flow must replace legacy free-name input without breaking historical vouchers'
);
assert(warehouse.includes('...buildWarehouseIssueScope(itemKind, issuePurpose, {') && read('src/utils/warehouseIssueScope.ts').includes("if (itemKind === 'equipment') return team;") && read('src/utils/warehouseIssueScope.ts').includes('sourceWorkCategoryId: links.sourceWorkCategoryId'), 'Equipment must never persist material work-category or room linkage while material allocation remains intact');
assert(warehouse.includes('Thiết bị quản lý toàn công trình/dự án, không tính theo Căn/Phòng và không tham gia định mức vật tư.'), 'Warehouse catalog must state the project-wide equipment/material-norm separation');

const equipmentCatalogUi = read('src/components/EquipmentCatalogPanel.tsx');
const equipmentTrashUi = read('src/components/EquipmentDeletedCatalogRecovery.tsx');
const normEditorTextSize = materialNormModal.match(/<form onSubmit=\{handleSubmit\}[^>]*className="[^"]*\b(text-(?:xs|sm|base))\b/);
const equipmentEditorControl = equipmentCatalogUi.match(/const FIELD_CLASS = '([^']+)'/);
assert(normEditorTextSize?.[1] === 'text-xs' && equipmentEditorControl?.[1].split(' ').includes(normEditorTextSize[1]),
  'Thêm thiết bị input/select must match text-xs (12px) of Thêm định mức mới');
assert(equipmentEditorControl?.[1].includes('p-2.5') && equipmentEditorControl[1].includes('font-semibold')
  && equipmentCatalogUi.includes("const TEXTAREA_CLASS = FIELD_CLASS.replace('font-semibold', 'font-medium')"),
  'Equipment fields should match material norm input padding and input/textarea weights');
const equipmentForm = equipmentCatalogUi.slice(equipmentCatalogUi.indexOf('{edit && <section'), equipmentCatalogUi.indexOf('{status === \'ready\' && !edit'));
assert(equipmentForm.includes('<strong className="text-xs font-bold text-slate-900">')
  && equipmentForm.includes('className="block text-xs font-bold text-slate-700')
  && !equipmentForm.includes('className="block text-xs font-semibold text-slate-700'),
  'Thêm thiết bị title and labels must match Add Material Norm 12px/bold typography');
assert(equipmentForm.includes('text-xs font-bold text-indigo-700') && equipmentForm.includes('text-xs font-bold text-white')
  && equipmentForm.includes('min-h-10') && equipmentForm.includes('sm:grid-cols-2'),
  'Equipment editor actions must retain accessible touch size and responsive layout with consistent bold text');
const equipmentCatalogLogic = read('src/lib/equipmentCatalog.ts');
const equipmentCatalogRules = read('firestore.rules');
const equipmentTemplatePicker = read('src/components/CatalogTemplatePickerModal.tsx');
assert(
  equipmentCatalogUi.includes('<AddSourceMenu')
  && equipmentCatalogUi.includes('kind="equipment"')
  && equipmentCatalogUi.includes('await saveEquipmentCatalogBatch(projectId, unique)')
  && equipmentTemplatePicker.includes("kind === 'equipment'")
  && equipmentTemplatePicker.includes("'equipment_catalog'"),
  'Equipment must support safe Create New or Import from another project/template using canonical Firestore catalog',
);
assert(
  equipmentCatalogUi.includes('<QuickSortBar')
  && equipmentCatalogUi.includes('itemCount={items.length}')
  && equipmentCatalogUi.includes("key: 'category', label: 'Nhóm thiết bị'")
  && equipmentCatalogUi.includes("key: 'unit', label: 'ĐVT'"),
  'Equipment quick-sort must follow common 6+ item rule and sort by name, group, unit and brand',
);
assert(
  warehouse.includes('data-hnl-catalog-settings-link="true"')
  && warehouse.includes('onOpenNormModal(warehouseCatalogTab, undefined, true)')
  && warehouse.includes("'Thiết lập thiết bị' : 'Thiết lập vật tư'"),
  'Warehouse catalog setup button must open the correct Vật tư / Thiết bị tab',
);
assert(
  equipmentCatalogUi.includes('editingExisting ?')
  && equipmentCatalogUi.includes("editingExisting ? 'Lưu thay đổi' : 'Lưu'")
  && equipmentCatalogUi.includes('{!editingExisting && <button'),
  'Equipment edit mode, including legacy voucher-backed rows, must not expose Save & add another',
);
assert(
  equipmentCatalogUi.includes('value={edit.unit} disabled={busy}')
  && equipmentCatalogUi.includes('const migrateUnit = async (fromUnit: string)')
  && equipmentCatalogUi.includes('equipmentMetadata,')
  && !equipmentCatalogUi.includes('ĐVT mới (chỉ đổi nhãn 1:1)'),
  'Equipment uses one editable unit field and guarded atomic migration on Save',
);
assert(
  equipmentCatalogUi.includes('Chọn tất cả (')
  && equipmentCatalogUi.includes('Xóa đã chọn (')
   && equipmentCatalogUi.includes("aria-label={'Xóa thiết bị ' + item.name}")
  && config.includes('EquipmentDeletedCatalogRecovery')
  && config.includes('purgeableTrashCount > 0')
  && config.includes('trashOperations.length + warehouseTrashCount + equipmentTrashCount')
  && equipmentTrashUi.includes('restoreEquipmentCatalog(projectId, { id: item.id, name: item.name, unit: item.unit, revision: item.revision })')
  && equipmentTrashUi.includes('includeDeleted: true')
  && equipmentTrashUi.includes('epoch.current !== scope')
  && !equipmentTrashUi.includes('purgeTrashOperation')
  && equipmentCatalogUi.includes('Khôi phục tại Cài đặt → Thùng rác.')
  && !equipmentCatalogUi.includes('restoreCatalogItem(item)')
  && equipmentCatalogUi.includes('disabled={busy || !deletable || !target}'),
  'Equipment catalog must offer safe single/bulk delete and restore while disabling legacy/history deletions',
);
assert(
  equipmentCatalogLogic.includes("getDocsFromServer(collection(db, 'projects', projectId, 'inventory_balances'))")
  && equipmentCatalogLogic.includes('softDeleteEquipmentCatalogBatch')
  && equipmentCatalogLogic.includes('restoreEquipmentCatalog')
  && equipmentCatalogLogic.includes('(options.includeDeleted || item.deletedAt == null)'),
  'Equipment soft delete must preflight ledger and balances, while warehouse listeners exclude deleted metadata',
);
assert(
  equipmentCatalogRules.includes("match /equipment_catalog/{equipmentId}")
  && equipmentCatalogRules.includes("'deletedAt','deletedByUid'")
  && equipmentCatalogRules.includes('allow delete: if false;'),
  'Equipment catalog requires ADMIN-only lifecycle updates and hard-delete denial',
);


// Manual catalog order: authoritative IDs remain stable, hidden rows keep slots.
const manualOrderFixture = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
const manualOrderMoved = reorderVisibleCatalogItems(manualOrderFixture, ['d', 'b']);
assert(
  manualOrderMoved?.map(item => item.id).join(',') === 'a,d,c,b',
  'Filtered manual sort must preserve hidden catalog slots and exact IDs',
);
assert(reorderVisibleCatalogItems(manualOrderFixture, ['b', 'b']) === null,
  'Manual sort must reject duplicated selections');
assert(reorderVisibleCatalogItems(manualOrderFixture, ['b', 'missing']) === null,
  'Manual sort must fail closed for stale/missing IDs');
assert(reorderVisibleCatalogItems(manualOrderFixture, ['b', 'd']) === null,
  'Manual sort must reject unchanged order');
assert(catalogOrderRank(undefined) === Number.MAX_SAFE_INTEGER && catalogOrderRank(2) === 2,
  'Legacy unranked items must retain stable fallback ordering');

const manualMaterialUi = read('src/components/MaterialNormModal.tsx');
const manualApp = read('src/App.tsx');
const manualCatalogType = read('src/types.ts');
assert(
  manualMaterialUi.includes('reorderVisibleCatalogItems(fullManualNormOrder, visibleIds)')
  && manualMaterialUi.includes('onReorderNorms?.(result.map(item => item.id))')
  && manualMaterialUi.includes('<MoveOrderControls')
  && manualMaterialUi.includes('onDragStart={() => setDraggedNormId(norm.id)}')
  && manualApp.includes('onReorderNorms={handleReorderMaterialNorms}')
  && manualApp.includes('const handleReorderMaterialNorms')
  && manualCatalogType.includes('order?: number;'),
  'Material manual order must be ID-safe, ADMIN-only, Cloud-synchronized, keyboard/touch accessible',
);
assert(
  equipmentCatalogUi.includes('reorderVisibleCatalogItems(orderedSavedRecords, ids)')
  && equipmentCatalogUi.includes('await reorderEquipmentCatalog(projectId,')
  && equipmentCatalogUi.includes('<MoveOrderControls')
  && equipmentCatalogUi.includes('draggable={canReorderEquipment && Boolean(item.id)}')
  && equipmentCatalogLogic.includes('export async function reorderEquipmentCatalog')
  && equipmentCatalogLogic.includes('record.revision !== revisions.get(orderedIds[index])')
  && equipmentCatalogLogic.includes('tx.update(refs[index], {')
  && equipmentCatalogLogic.includes('identity fields of a previously created catalog row')
  && equipmentCatalogRules.includes("'deletedAt','deletedByUid','order'"),
  'Equipment manual order must persist to Firestore with revision checks without dropping ranking on edit',
);

// Quick Edit must expose exactly one row per canonical equipment identity, even
// when old vouchers use both Cái and Bộ. Duplicate row keys corrupt grid edits.
assert(
  warehouse.includes('const seenEquipmentIdentityKeys = new Set<string>();')
  && warehouse.includes('if (!key || seenEquipmentIdentityKeys.has(key)) return [];')
  && warehouse.includes('unit: master?.unit || item.unit,')
  && !warehouse.includes('!master && sameNameInLedger.some('),
  'Quick Edit must dedupe legacy equipment by identity, preserve the master unit and allow safe metadata entry for multiple historical units',
);
assert(
  equipmentCatalogUi.includes("if (equipmentSortBy === 'none') return sortManualEquipment(a, b);")
  && !equipmentCatalogUi.includes('name: a.displayName || a.name'),
  'Manual equipment display and Cloud reorder must use the same canonical order, even after displayName changes',
);

// Regression: direct unit edits use one field, and real warehouse history is
// migrated atomically with the metadata after an explicit 1:1 confirmation.
assert(equipmentCatalogUi.includes('const migrateUnit = async (fromUnit: string)')
  && equipmentCatalogUi.includes('if (changingUnit && hasVouchersLocally)')
  && equipmentCatalogUi.includes('await migrateUnit(err.storedUnit);')
  && equipmentCatalogUi.includes('equipmentMetadata,')
  && equipmentCatalogUi.includes('Chỉ sửa đơn vị ghi nhầm theo tỷ lệ 1:1')
  && equipmentCatalogLogic.includes('export class EquipmentUnitMigrationRequiredError extends Error')
  && equipmentCatalogLogic.includes('throw new EquipmentUnitMigrationRequiredError(existing.unit);'),
  'Equipment unit changes must use one input and explicit Cloud-guarded atomic migration');

// Regression: legacy Máy hàn voucher units cannot block metadata-only saves.
assert(
  equipmentCatalogLogic.includes('if (!existsOnServer && units && !units.has(next.unit))')
  && equipmentCatalogLogic.includes('if ((normalizeUnit(existing.unit) || existing.unit) !== next.unit && historicalNames.has(')
  && equipmentCatalogLogic.includes('tx.update(refs[index], {')
  && equipmentCatalogLogic.includes('displayName = clean(entry.displayName || name, 180)')
  && equipmentCatalogLogic.includes('const catalogSnapshot = await getDocsFromServer('),
  'Existing equipment metadata must be editable regardless of mismatched old voucher units; new catalogs must preserve existing unit identity',
);
assert(
  equipmentCatalogUi.includes('Tên thiết bị hiển thị')
  && equipmentCatalogUi.includes('Tên định danh trên phiếu kho:')
  && equipmentCatalogUi.includes("{ ...prev, displayName: event.target.value }")
  && equipmentCatalogUi.includes('Chú ý: phiếu kho của thiết bị này đang có nhiều ĐVT')
  && equipmentCatalogUi.includes('data-hnl-equipment-unit-guidance="true"')
  && warehouse.includes('displayName: master?.displayName || item.name')
  && warehouse.includes('Tên hiển thị (sửa được)')
  && warehouse.includes('item.displayName || item.name'),
  'Display-name edits must be visible in management, stock catalog, picker and quick editor without changing voucher identity',
);
assert(
  equipmentCatalogRules.includes("'name','displayName','unit'")
  && equipmentCatalogRules.includes("'displayName','unit','category'")
  && equipmentCatalogRules.includes('request.resource.data.name == resource.data.name'),
  'ADMIN may edit display label while immutable warehouse name and RULES remain protected',
);

assert(!crewUiForPc.includes('value={logStructureGroupId}'), 'Crew add/edit form must keep the Khu/Khối selector hidden');
assert(crewUiForPc.includes('hnl-crew-date-input') && crewUiForPc.includes('aria-label="Chọn ngày quân số"'), 'Crew date must remain directly clickable while hiding the redundant browser dropdown icon');
const globalThemeCss = read('src/index.css');
assert(read('src/components/HomeDashboard.tsx').includes('hnl-home-dashboard'), 'Home dashboard must opt into the centralized dark surface override');
assert(globalThemeCss.includes('.hnl-home-dashboard') && globalThemeCss.includes('.hnl-crew-date-input'), 'Global theme must cover Home dark mode and the Crew date control centrally');

assert(!defectUi.includes('text-[9px] font-bold text-slate-500">Tên cấp Khu/Khối</div>'), 'Floor manager must not repeat the Khu/Khối level name in a separate card');
assert(photoAttachmentUiForPc.includes('compactViewerButton?: boolean;') && photoAttachmentUiForPc.includes('Mở ảnh hiện trường toàn màn hình'), 'Crew field-photo button must open the shared full-screen viewer directly without expanding thumbnails');
assert(workVolumeUi.includes('<DataManagementMenu'), 'Work Volume must use the shared Data Management menu');
assert(workVolumeUi.includes('onImportFile={hasStructureManageAccess ? handleImportExcelWorkVolumes : undefined}'), 'Work Volume Excel menu must hide import from roles without structure-manage permission');
assert(workVolumeUi.includes('exportLabel="Xuất hạng mục để chỉnh sửa"'), 'Work Volume Excel export must keep the agreed editing-oriented label');
assert(workVolumeUi.includes('{hasStructureManageAccess && ('), 'Work Volume must hide ADMIN-only create actions from Engineer/Viewer');

const multiProjectAccessUi = read('src/components/MultiProjectAccessPanel.tsx');
const securityModalUi = read('src/components/SecurityModal.tsx');
const multiProjectOverviewUi = read('src/components/MultiProjectOverview.tsx');
const homeDashboardUi = read('src/components/HomeDashboard.tsx');
const navSource = read('src/components/BottomNav.tsx');
// Map pin labels are z-50; isolate their stacking context instead of raising
// the global z-40 mobile bar (which would cover unrelated z-50 dialogs).
const floorPlanStackingSource = read('src/components/FloorPlanDefectTab.tsx');
assert(navSource.includes('fixed bottom-0 left-0 right-0 z-40'), 'Mobile navigation must remain z-40 so ordinary z-50 modals stay above it');
assert(floorPlanStackingSource.includes('overflow-hidden isolate border border-slate-300 select-none group shadow-inner'), 'Map viewport must isolate z-50 Defect labels beneath the global mobile navigation');
assert(floorPlanStackingSource.includes("isFullscreen ? 'fixed inset-0 z-[100]"), 'Fullscreen map must still paint above mobile navigation');
assert(navSource.includes('setActiveTab(tab);'), 'Primary navigation must send the selected destination to the App navigation coordinator');
assert(!navSource.includes('if (tab === activeTab)') && navSource.includes("Always delegate to App's authoritative activeTabRef check"), 'BottomNav must not drop a rapid next-tab click by short-circuiting against a stale activeTab prop');
assert(navSource.includes('Trợ lý HNL AI') && !navSource.includes('HNL AI Assistant'), 'BottomNav must use consistent Vietnamese HNL AI wording');
assert(navSource.includes('max-h-[min(70dvh,26rem)]') && navSource.includes('overflow-y-auto overscroll-contain'), 'Mobile More menu must stay scrollable on short/landscape screens');
assert(navSource.includes('aria-label="Mở thêm phân hệ"') && navSource.includes('aria-expanded={showMore}'), 'Mobile More menu must expose expanded state and a Vietnamese accessibility label');
assert(navSource.includes('data-hnl-nav-tab={tab.id}') && navSource.includes('data-hnl-nav-tab="chat"'), 'Primary navigation must expose stable diagnostic tab IDs for runtime switching tests');
assert(navSource.includes('data-hnl-nav-surface="desktop"') && navSource.includes('data-hnl-nav-surface="mobile"'), 'Runtime navigation diagnostics must distinguish desktop rail from mobile bottom bar');
assert(navSource.includes('data-hnl-nav-tab="volume"'), 'Mobile More menu must expose Work Volume as a stable runtime navigation destination');
assert(navSource.includes('Defect chưa nghiệm thu') && !navSource.includes('Defect chưa xử lý'), 'Navigation Defect badge label must match the counted status: all Defect not yet accepted');
assert(homeDashboardUi.includes('Defect chưa nghiệm thu') && !homeDashboardUi.includes('defect chưa nghiệm thu'), 'Home dashboard must capitalize Defect consistently');
assert(!navSource.includes('startTransition(() => setActiveTab(tab))'), 'Primary navigation must not keep the old heavy screen visible through a React transition');
assert(navSource.includes('onPointerEnter={() => onPreloadTab?.(tab.id)}'), 'Desktop pointer hover must preload the destination lazy chunk');
assert(!navSource.includes('onPreloadTab?.(tab);'), 'Touch pointer-down feedback must not start heavy lazy chunk parsing before mobile paint');
assert(appSource.includes('const preloadTab = React.useCallback') && appSource.includes('onPreloadTab={preloadTab}'), 'App must map navigation intent to the destination lazy loader');
assert(appSource.includes('navigationRequestRef') && appSource.includes('requestId !== navigationRequestRef.current'), 'Rapid navigation must invalidate stale tab transitions so the last click wins');
assert(appSource.includes('const navigationTargetRef = useRef<TabType | null>(null)') && appSource.includes('tab === activeTabRef.current && navigationTargetRef.current == null') && appSource.includes('navigationTargetRef.current = tab') && appSource.includes('activeTabRef.current = tab'), 'Rapid navigation must use synchronous target/active refs so a click cannot be dropped between React renders');
assert(appSource.includes('navigationCommitTimerRef') && appSource.includes('commitDelayMs = rapidMode ? 48 : 0') && appSource.includes('setNavigationTargetTab(tab)'), 'Primary navigation must commit normal taps without artificial hold while retaining a short rapid-tap last-click-wins window');
assert(appSource.includes('if (tab === activeTabRef.current && navigationTargetRef.current == null)') && appSource.includes('navigationTargetRef.current = null;') && appSource.includes('setNavigationTargetTab(null);'), 'Re-tapping the already active tab with no pending destination must remain a true no-op without preload/remount delay');
assert(appSource.includes('navigationTargetTab === activeTab && navigationTargetRef.current === navigationTargetTab') && appSource.includes('setNavigationTargetTab((current) => current === activeTab ? null : current)'), 'Settled navigation cleanup must not clear a newer rapid-click target');
assert(appSource.includes('rapidTap = sinceLastRequest < 220') && appSource.includes('navigationRapidUntilRef.current = now + 320'), 'Rapid navigation mode must be cadence-driven and bounded');
assert(appSource.includes('window.clearTimeout(navigationCommitTimerRef.current)'), 'Each newer navigation request must cancel the previous pending heavy-screen commit');
const navigationCoordinator = appSource.slice(appSource.indexOf('const navigateToTab'), appSource.indexOf('// Warm primary field screens'));
assert(!navigationCoordinator.includes('React.startTransition') && appSource.includes('data-hnl-navigation-target'), 'Settled heavy-tab commit must remain direct while the requested destination is shown immediately');
assert(appSource.includes('activeTabRef.current') && appSource.includes('Project presence tab update warning:'), 'Presence heartbeat must stay stable across tab switches and update the tab label separately');
assert(appSource.includes("const photoRealtimeActive = activeTab === 'floorplan' || activeTab === 'crew' || activeTab === 'chat'") && appSource.includes('[activeProjectId, photoRealtimeActive, cloudUserKey'), 'Photo metadata realtime must remain stable while switching between photo-capable tabs');
assert(appSource.includes('data-hnl-active-tab={navigationTargetTab || activeTab}') && appSource.includes('data-hnl-mounted-tab={activeTab}') && appSource.includes('navigationTargetTab && navigationTargetTab !== activeTab'), 'Pending navigation must switch the visible tab shell immediately while deferring the heavy screen mount');
assert(appSource.includes('const [mountedPrimaryTabs, setMountedPrimaryTabs]') && appSource.includes('data-hnl-tab-instance="floorplan"') && appSource.includes("style={{ display: visibleTab === 'floorplan' ? 'contents' : 'none' }}"), 'Primary operational tabs must preserve the existing screen instance after first open');
assert(appSource.includes('!mountedPrimaryTabs.includes(navigationTargetTab)') && appSource.includes('PRIMARY_TAB_IDS.includes(tab)'), 'Primary keep-alive must coexist with first-open deferred mounting and last-click-wins');
const floorPlanKeepAliveSource = read('src/components/FloorPlanDefectTab.tsx');
assert(floorPlanKeepAliveSource.includes('isActive?: boolean;') && floorPlanKeepAliveSource.includes('if (!isActive) {') && floorPlanKeepAliveSource.includes('if (!isActive || !canEditDefects'), 'Hidden Floor Plan keep-alive instance must suspend global shortcuts and automatic repair writes');
assert(!appSource.includes('loaders.forEach((loader)'), 'Navigation warming must not parse all heavy primary screens in parallel');
assert(appSource.includes('nextTimer = window.setTimeout(next, warmGapMs)') && appSource.includes('loader().catch(() => undefined).finally(() =>'), 'Desktop background lazy warming must serialize heavy chunk parsing instead of overlapping imports');
assert(appSource.includes('if (connection?.saveData || isMobileRuntime) return;'), 'Mobile field runtime must skip background prewarm while desktop still respects Data Saver');
assert(!navigationCoordinator.includes('preloadTab(tab)') && navSource.includes("onPointerEnter={() => onPreloadTab?.(tab.id)}"), 'Click navigation must paint destination feedback before heavy lazy parsing; desktop may still warm on hover/background intent');
assert(appSource.includes('return isMobileRuntime ? next.slice(-1) : next;'), 'Mobile primary runtime must retain only the current heavy tab while desktop keeps warmed tabs');
const fileExportSource = read('src/utils/fileExport.ts');
const floorPlanSource = read('src/components/FloorPlanDefectTab.tsx');
const crewSource = read('src/components/CrewTabBase.tsx');
const warehouseSource = read('src/components/WarehouseTab.tsx');
const workVolumeSource = read('src/components/WorkVolumeTab.tsx');
assert(floorPlanSource.includes("if (!showQuickEdit || quickEditMode!=='rooms') return [];") && floorPlanSource.includes("if (!showQuickEdit || quickEditMode!=='defects') return [];") && crewSource.includes('if (!showQuickEdit) return [];') && warehouseSource.includes('if (!showQuickEdit) return [];') && workVolumeSource.includes('if (!showQuickEdit) return [];'), 'Quick Edit row preparation must stay dormant until the user opens the grid');
assert([floorPlanSource, crewSource, warehouseSource, workVolumeSource].every((source) => source.includes("import type { QuickGridColumn, QuickGridRow } from './QuickEditGridModal';") && source.includes("import('./QuickEditGridModal')") && source.includes('quickEditEnabled?: boolean;')), 'Primary heavy tabs must lazy-load Quick Edit and expose a runtime enable flag');
assert(appSource.includes('quickEditEnabled={allowPcQuickEdit}') && appSource.includes('canUsePcQuickEdit({') && appSource.includes('chromeDesktopSite, isDesktopRuntime'), 'Mobile Web/APK/Desktop Site must disable Quick Edit while PC remains enabled at narrow Windows/DPI viewports');
assert(crewSource.includes('isActive?: boolean;') && warehouseSource.includes('isActive?: boolean;') && workVolumeSource.includes('isActive?: boolean;'), 'Crew, Warehouse and Work Volume must expose active-tab suspension state');
assert(floorPlanSource.includes('if (!isActive) return;') && floorPlanSource.includes('new ResizeObserver') && floorPlanSource.includes("addEventListener('touchmove'"), 'Hidden Floor Plan must suspend viewport observers and gesture listeners');
assert(floorPlanSource.includes('const floorDefects = React.useMemo(') && floorPlanSource.includes('const floorRooms = React.useMemo(') && floorPlanSource.includes('const floorRoomById = React.useMemo('), 'Floor Plan current-floor arrays and room lookup must stay referentially stable across UI-only renders');
assert(!floorPlanSource.includes("import { detectRoomsFromDxf") && floorPlanSource.includes("await import('../utils/dxfRoomDetection')"), 'DXF parser/rendering must load only when a user actually imports a DXF');
assert(crewSource.includes("import('./CatalogTemplatePickerModal')") && workVolumeSource.includes("import('./CatalogTemplatePickerModal')") && !crewSource.includes("import { CatalogTemplatePickerModal") && !workVolumeSource.includes("import { CatalogTemplatePickerModal"), 'Template picker must stay out of Crew/Work Volume first-view chunks until opened');
assert(crewSource.includes('const sortedTeams = useMemo('), 'Crew team directory sorting must not rerun on every unrelated UI render');
assert(appSource.includes('const floorNames = useMemo(') && appSource.includes('const unhandledDefectsCount = useMemo('), 'App navigation renders must not rebuild stable floor/defect summaries');
const aiPageSource = read('src/features/ai/AiAssistantPage.tsx');
assert(aiPageSource.includes('Trợ lý HNL AI') && aiPageSource.includes('Khóa API (API Key) riêng') && !aiPageSource.includes('HNL AI Assistant'), 'HNL AI page must explain AI/API terminology in Vietnamese');
assert(!appSource.includes("from './utils/excelExport'"), 'App startup must not statically pull the XLSX export module');
assert(!fileExportSource.includes("import * as XLSX from 'xlsx'") && fileExportSource.includes("const XLSX = await import('xlsx')"), 'Generic file export must lazy-load XLSX only on an actual workbook export');
assert(!appSource.includes("import { ExportPdfModal } from './components/ExportPdfModal'") && appSource.includes("const loadExportPdfModal = () => import('./components/ExportPdfModal')"), 'PDF export dialog must stay out of startup and load only when opened');
assert(!appSource.includes("import { MaterialNormModal } from './components/MaterialNormModal'") && appSource.includes("const loadMaterialNormModal = () => import('./components/MaterialNormModal')"), 'Material Norm dialog must stay out of startup and load only when opened');
assert(appSource.includes('{isProjectManagerOpen && (') && appSource.includes('<ProjectManagerModal'), 'Closed Project Manager must not stay mounted with background Firestore listeners');
const viteSource = read('vite.config.ts');
assert(!viteSource.includes("return 'vendor';") && viteSource.includes("return 'vendor-pdfjs';") && viteSource.includes("return 'vendor-jspdf';") && viteSource.includes("return 'vendor-xlsx';"), 'Vite must not pull every lazy dependency into one startup-wide vendor chunk');
for (const [label, source] of [['Floor Plan', floorPlanSource], ['Crew', crewSource], ['Warehouse', warehouseSource], ['Work Volume', workVolumeUi]] as const) {
  assert(!source.includes("import * as XLSX from 'xlsx'"), `${label} navigation chunk must not statically import XLSX`);
}
assert(!warehouseSource.includes("from '../utils/excelExport'") && !workVolumeUi.includes("from '../utils/excelExport'") && !crewSource.includes("from '../utils/excelExport'"), 'Primary field screens must lazy-load Excel export code only when the user invokes Excel actions');
assert(aiPageSource.includes("import type { HnlAiReportExportInput }") && aiPageSource.includes("await import('../../ai/export/aiReportExport')"), 'HNL AI navigation must defer Excel/PDF export implementation until export is requested');
assert(workVolumeUi.includes('grid w-full grid-cols-[minmax(0,1fr)_auto]') && workVolumeUi.includes('sm:grid-flow-col') && workVolumeUi.includes('triggerLabel="Quản lý dữ liệu"'), 'Work Volume mobile must keep Add and compact Data Management on one row while preserving the horizontal PC toolbar');
assert(workVolumeUi.includes('<AddSourceMenu') && workVolumeUi.includes('triggerLabel="Thêm hạng mục"') && workVolumeUi.includes('Lưu & thêm tiếp') && workVolumeUi.includes('value="continue"'), 'Work Volume Add must use the shared Add Source menu and retain save-and-continue multi-entry flow');
assert(crewSource.includes('order-1 col-span-2 lg:order-none lg:col-span-1') && crewSource.includes('order-2 col-span-2 flex h-11') && crewSource.includes("canOperate ? 'grid-cols-3' : 'grid-cols-2'") && crewSource.includes('lg:contents') && crewSource.includes('triggerLabel="Quản lý dữ liệu"'), 'Crew mobile must place Date and Record first, then group Copy / Share / Data on one compact utility row');
assert(warehouseSource.includes('order-first col-span-2') && warehouseSource.includes('grid grid-cols-3 gap-2 lg:contents') && warehouseSource.includes('<span className="sm:hidden">Danh mục</span>') && warehouseSource.includes('triggerLabel="Quản lý dữ liệu"'), 'Warehouse must keep Create Voucher primary and group Catalog / Norm / Data on one compact mobile row');
assert(floorPlanSource.includes('grid w-full grid-cols-2 gap-2') && floorPlanSource.includes('<span className="sm:hidden">Khu/Tầng</span>') && floorPlanSource.includes('triggerLabel="Quản lý dữ liệu"'), 'Floor Plan mobile must keep Khu/Tầng and compact Data Management side-by-side while PC keeps the horizontal action rail');

assert(navSource.includes("touchAction: 'manipulation'"), 'Primary navigation must opt into immediate touch manipulation');
assert(navSource.includes('onPointerDown={() => previewTab(tab.id)}'), 'Primary navigation must provide immediate pressed feedback before click activation');
assert(navSource.includes("active:scale-[0.96]") && navSource.includes("active:opacity-75"), 'Mobile primary navigation must expose visible touch feedback');
assert(multiProjectAccessUi.includes('Nhiều dự án'), 'Security Center must expose central multi-project access management');
const multiMemberEmailInput = multiProjectAccessUi.match(/<input\b[^]*?value=\{targetEmail\}[^]*?className="([^"]+)"[^]*?\/>/)?.[1] || '';
assert(multiMemberEmailInput.includes('text-sm') && multiMemberEmailInput.includes('px-3 py-2.5'), 'Multi-project email must preserve the original mobile typography and padding');
assert(multiProjectAccessUi.includes('data-hnl-multi-project-email="true"'), 'PC email typography must target only the multi-project email control');
assert(/@media \(min-width: 1024px\) and \(hover: hover\) and \(pointer: fine\) \{\s*input\[data-hnl-multi-project-email="true"\] \{\s*font-size: \.75rem;\s*line-height: 1rem;/.test(hnlThemeCss), 'Multi-project email typography must shrink only for desktop fine-pointer screens');
assert(securityModalUi.includes('Thành viên & phân quyền') && securityModalUi.includes('Theo dự án') && securityModalUi.includes('Nhiều dự án'), 'Security Center must unify member access under project and multi-project tabs');
assert(securityModalUi.includes('value={selectedPid}') && securityModalUi.includes('setSelectedPid'), 'Per-project member view must retain project switching');
assert(multiProjectAccessUi.includes('Không cấp quyền'), 'Central access manager must support explicit per-project revoke state');
assert(multiProjectAccessUi.includes('Áp dụng cho dự án đã chọn'), 'Central access manager must support batch role drafting without visiting each project');
assert(multiProjectAccessUi.includes('applyProjectMemberAccessChangesAtomically'), 'Central access manager must commit canonical membership through the atomic multi-project engine');
assert(multiProjectAccessUi.includes("liveActorRole.verification !== 'verified'"), 'Central access manager must fail closed when live ADMIN verification is unavailable');
assert(!appSource.includes('!isOnline || authorizedChatProjects.length < 2'), 'Verified cached multi-project overview must remain available during offline startup');
assert(multiProjectOverviewUi.includes('Tổng quan dự án'), 'Secondary multi-project overview must remain available');
assert(multiProjectOverviewUi.includes('Mở dự án'), 'Multi-project overview must offer an explicit project entry action');
assert(homeDashboardUi.includes('Tổng quan công trường') && !homeDashboardUi.includes('Trung tâm điều hành HNL QLTC'), 'Home must use the compact non-duplicated command-center heading');
assert(homeDashboardUi.includes('Mở thẳng dự án này khi khởi động'), 'Home must expose an explicit quick-start project preference');
assert(homeDashboardUi.includes('Chưa tải được dữ liệu quân số'), 'Home must clearly mark unavailable project manpower data without inventing metrics');
assert(!homeDashboardUi.includes('Firebase / R2 / projectId / RBAC không thay đổi.'), 'Home must not expose implementation/audit notes to end users');
assert(appSource.includes("useState<TabType>(getRememberedTab)") && appSource.includes("return remembered && PRIMARY_TAB_IDS.includes(remembered) ? remembered : 'home'"), 'Home remains the safe default while an existing session may resume its last primary tab');
assert(appSource.includes("new URLSearchParams(window.location.search).get('app') === 'desktop'") && appSource.includes("isDesktopRuntime || chromeDesktopSite ? 'pl-[84px]' : 'lg:pl-[84px]'") && appSource.includes('forceDesktopRail={isDesktopRuntime || chromeDesktopSite}'), 'Windows EXE runtime must reserve the left rail even when its viewport becomes narrower than the browser desktop breakpoint');
assert(navSource.includes("'home' | 'warehouse'"), 'Navigation type must include Home');
assert(navSource.includes('forceDesktopRail') && navSource.includes("forceDesktopRail ? 'flex' : 'hidden lg:flex'") && navSource.includes("forceDesktopRail ? 'hidden' : 'lg:hidden'") && navSource.includes('bg-white text-slate-700'), 'Windows EXE must keep the desktop left rail at narrow widths while browser/mobile keeps responsive bottom navigation');
assert(!navSource.includes('APP_VERSION') && !navSource.includes('HNL QLTC · Trang chủ'), 'Desktop rail must not duplicate the header logo or persistent version label');
assert(navSource.includes("label: 'Trang chủ'"), 'Visible Home navigation label must be Vietnamese: Trang chủ');
assert(homeDashboardUi.includes('Bảng theo dõi nhân công nhiều dự án'), 'Trang chủ must expose multi-project manpower reporting');
assert(homeDashboardUi.includes('fetchProjectCrewReportData'), 'Trang chủ must load only targeted manpower/team data for other projects');
assert(appSource.includes('getVerifiedCachedHomeProjects') && appSource.includes('getCachedVerifiedProjectRole(project.id, identity)'), 'Trang chủ must render only identity-bound verified cached projects before realtime discovery');
assert(homeDashboardUi.includes('crewReportSessionCache') && homeDashboardUi.includes('setReportProjects(activeProjectId ? [activeFallback, ...cachedRemoteProjects]'), 'Trang chủ must show active-project manpower immediately and reuse same-session remote manpower while refreshing');
assert(homeDashboardUi.includes('Chia sẻ bảng theo dõi nhân công'), 'Trang chủ manpower report must expose the agreed share-report action');
assert(homeDashboardUi.includes('buildCrewReportMatrices') && homeDashboardUi.includes('colSpan={4}') && homeDashboardUi.includes('Tổng QS/ngày') && homeDashboardUi.includes('TỔNG'), 'Trang chủ manpower report must render date rows, team column groups, daily totals and a final column-total row');
assert(homeDashboardUi.includes('relative isolate max-h-[440px] overflow-auto overscroll-contain') && homeDashboardUi.includes('<tr className="h-8">') && homeDashboardUi.includes('sticky top-[31px]'), 'Trang chủ crew table sticky header must stay contained and overlap by 1px so no scroll seam can show through');
assert(homeDashboardUi.includes('min-w-[118px] border-r border-slate-200 bg-slate-100 px-3 py-2 text-center align-middle">Ngày</th>'), 'Trang chủ crew report Ngày header must stay horizontally centered.');
const crewUi = read('src/components/CrewTabBase.tsx');
const crewShareUi = read('src/components/CrewReportShareModal.tsx');
// Regression: shared PNG and preview tables must paint consistent rows.
assert(crewShareUi.includes('All cells in the TỔNG row must share the SAME blue fill')
  && crewShareUi.includes("ctx.fillStyle = '#dbeafe';\n      ctx.fillRect(detailX, totalRowY")
  && crewShareUi.includes("dateIndex % 2 === 0 ? 'bg-white' : 'bg-slate-50'")
  && !crewShareUi.includes("ctx.fillStyle = '#e2e8f0';\n      ctx.fillRect(detailX, totalRowY")
  && !crewShareUi.includes('border-r border-blue-100 bg-blue-50/60'),
  'Crew share total and date-row backgrounds must remain uniform in PNG and preview');


assert(crewUi.includes('Chia sẻ bảng theo dõi nhân công') && !crewUi.includes('1 ngày / nhiều ngày · nội dung / ảnh'), 'Crew screen must expose the concise consolidated share-report entry');
assert(crewUi.includes('<AddSourceMenu') && crewUi.includes('triggerLabel="Thêm đội"') && crewUi.includes('Lưu & thêm tiếp') && crewUi.includes('value="continue"'), 'Team Directory Add must use the shared Add Source menu and retain save-and-continue multi-entry flow');
assert(warehouse.includes('Tạo phiếu') && warehouse.indexOf('Tạo phiếu') < warehouse.indexOf('Danh mục kho'), 'Warehouse PC primary Create Voucher action must precede Catalog and Norms');
assert(
  crewUi.includes('workVolumeAppliesToFloor')
  && crewUi.includes('getWorkVolumeOptionsForFloor')
  && crewUi.includes('getSubItemSuggestions')
  && crewUi.includes("openCrewPicker(fIdx, cIdx, 'category')")
  && crewUi.includes("openCrewPicker(fIdx, cIdx, 'subitem')")
  && crewUi.includes('crewCustomEntry')
  && crewUi.includes('uniqueOptions')
  && crewUi.includes('selected.subItems.some(existing => normalizeLinkText(existing) === normalizeLinkText(normalizedName))')
  && crewUi.includes('const duplicate = fw.categories.some(')
  && crewUi.includes('<button type="button" onClick={confirmCustomName}')
  && !crewUi.includes('<form onSubmit={e => { e.preventDefault(); const name = crewPickerQuery.trim();')
  && crewUi.includes('role="dialog" aria-modal="true"')
  && !crewUi.includes('crew-category-options-')
  && !crewUi.includes('crew-subitem-options-'),
  'Crew entry must use the accessible category/sub-item picker with declared suggestions, custom entry and normalized duplicate prevention',
);
const reportTotalWidthIndex = crewShareUi.indexOf('const totalWidth = 100;');
const reportDetailWidthIndex = crewShareUi.indexOf('const detailWidth = params.showWorkDetails ? 300 : 0;');
const reportFixedWidthIndex = crewShareUi.indexOf('const fixedColumnsWidth = serialWidth + dateWidth + totalWidth + detailWidth;');
assert(reportTotalWidthIndex >= 0 && reportDetailWidthIndex >= 0 && reportFixedWidthIndex > reportTotalWidthIndex && reportFixedWidthIndex > reportDetailWidthIndex,
  'Crew report image widths must be declared before use');
assert(crewUi.includes('openRoomOnFloorPlan') && crewUi.includes('openDefectOnFloorPlan') && crewUi.includes('qlct_diagnostic_navigation_request') && crewUi.includes('qlct_pending_defect_navigation'), 'Team detail must drill down to exact room/defect entities on the floor plan');
assert(crewUi.includes('Xem các Căn / Phòng đội đang làm') && crewUi.includes('Mở Defect trên mặt bằng') && crewUi.includes('Căn / Phòng:'), 'Team KPI, room and defect cards must expose direct-view affordances and linked room labels');
assert(
  crewUi.includes('Nhu cầu theo KL giao')
  && crewUi.includes('Nhu cầu theo KL thực hiện')
  && crewUi.includes('Chênh lệch Xuất - Nhu cầu')
  && !crewUi.includes('ĐM theo KL giao')
  && !crewUi.includes('ĐM theo KL đã thi công'),
  'Team material reconciliation must label calculated quantities as material demand instead of ambiguous ĐM abbreviations'
);
assert(crewUi.includes("'__teamId': item.id") && crewUi.includes("'Tên Đội Thi Công': item.name") && crewUi.includes("key === '__teamId' ? { hidden: true } : {}"), 'Team Excel download must keep human team name visible and technical teamId hidden');
assert(crewUi.includes("const teamNameAliases = new Set([") && crewUi.includes("if (!normalized || normalized.startsWith('__')) return false;") && crewUi.includes("if (rawTeamId && nameStr === rawTeamId)"), 'Team Excel re-import must never resolve __teamId as the human-facing team-name column');
assert(defectUi.includes('activeDefectRoomName') && defectUi.includes('🏠 Căn / Phòng:'), 'Defect list/detail must show linked Căn / Phòng when roomId resolves');
assert(!defectUi.includes('⚡ Chọn Nhanh Bằng 1 Click:') && !defectUi.includes('✅ Đội Defect đang chọn:') && !defectUi.includes('🏢 Đội trên mặt bằng tầng:') && !defectUi.includes('📋 Đội đã khai báo:'), 'Defect assignee editor must not duplicate the canonical team selector with repeated quick-pick blocks');
assert(defectUi.includes('buildDefectShareText(defect, defectRoomName)') && defectUi.includes('buildDefectShareText(activeDefectDetail, activeDefectRoomName)'), 'Defect share must use the linked Căn/Phòng name in list and detail flows');
assert(crewShareUi.includes('Sao chép nội dung') && crewShareUi.includes('Chia sẻ ảnh') && crewShareUi.includes('Tải ảnh'), 'Crew report sharing must support content, image share and image download');
assert(!crewShareUi.includes('Tải ảnh PNG') && !crewShareUi.includes('JPEG'), 'Crew report UI must not expose image file-format jargon');
assert(crewShareUi.includes('colSpan={metricColumns[team.teamKey].length}') && crewShareUi.includes('— = chưa báo') && crewShareUi.includes('Tổng QS/ngày') && crewShareUi.includes('TỔNG'), 'Crew report preview must preserve dynamic columns and daily/column totals when zero shifts are hidden');
assert(crewShareUi.includes('relative isolate max-h-[42vh] overflow-auto overscroll-contain') && crewShareUi.includes('<tr className="h-8">') && crewShareUi.includes('sticky top-[31px]'), 'Crew share preview sticky header must stay contained and overlap by 1px so no scroll seam can show through');
// Regression: three sticky header rows must paint fully opaque in dark mode during
// vertical/horizontal scrolling; keep the matrix columns and their 31/62px overlap.
assert(homeDashboardUi.includes('className="hnl-crew-report-table w-full text-left text-xs"')
  && crewShareUi.includes('className="hnl-crew-report-table w-full text-left text-xs"'),
  'Home and Share crew report matrices must use the same scoped seamless sticky header table');
assert(hnlThemeCss.includes('.hnl-crew-report-table {\n  border-collapse: separate;\n  border-spacing: 0;'),
  'Crew report sticky headers must not use the collapsed border painting model');
for (const marker of ['thead th {', 'thead th.bg-indigo-50 {', 'thead th.bg-blue-50 {', 'thead th.bg-slate-50 {']) {
  assert(hnlThemeCss.includes(`html[data-hnl-theme="dark"] .hnl-crew-report-table ${marker}`),
    `Crew report dark-mode header opaque color guard missing: ${marker}`);
}
assert(hnlThemeCss.includes('background-color: #1d3152 !important;\n  color: #bfdbfe !important;')
  && hnlThemeCss.includes('background-color: #19354c !important;\n  color: #bae6fd !important;'),
  'Crew report dark-mode group and total header backgrounds must stay opaque');


const crewReportRows = buildCrewReportRows([{
  projectId: 'p1', projectName: 'DA 1',
  teams: [
    { id: 't1', name: 'Đội A', leader: '', defaultCount: 0 },
    { id: 't2', name: 'Đội B', leader: '', defaultCount: 0 },
  ],
  records: [
    {
      id: 'r1', teamId: 't1', teamName: 'Đội A', leaderName: '', date: '2026-09-22',
      workerCount: 0, morningCount: 0, afternoonCount: 0, eveningCount: 0, taskDescription: '',
    },
    {
      id: 'r2', teamId: 't1', teamName: 'Đội A', leaderName: '', date: '2026-09-23',
      workerCount: 3, morningCount: 3, afternoonCount: 2, eveningCount: 1, taskDescription: '',
    },
    {
      id: 'r3', teamId: 't2', teamName: 'Đội B', leaderName: '', date: '2026-09-23',
      workerCount: 2, morningCount: 2, afternoonCount: 2, eveningCount: 0, taskDescription: '',
    },
  ],
}], '2026-09-22', '2026-09-23');
const zeroReport = crewReportRows.find((row) => row.teamId === 't1' && row.date === '2026-09-22');
const missingReport = crewReportRows.find((row) => row.teamId === 't2' && row.date === '2026-09-22');
assert(Boolean(zeroReport?.reported) && zeroReport?.morning === 0 && zeroReport?.dailyHeadcount === 0, 'Crew report must preserve an explicit zero as reported, not missing');
assert(missingReport?.reported === false && missingReport?.morning === null, 'Crew report must distinguish missing daily report from zero');
const matrices = buildCrewReportMatrices(crewReportRows);
assert(matrices.length === 1 && matrices[0].teams.length === 2 && matrices[0].dates.length === 2, 'Crew report matrix must group teams into columns and dates into rows');
assert(matrices[0].dates[0].cells['id:t1']?.reported === true && matrices[0].dates[0].cells['id:t2']?.reported === false, 'Crew report matrix must preserve reported-zero versus missing semantics');
assert(matrices[0].dates[0].totalDailyHeadcount === 0 && matrices[0].dates[1].totalDailyHeadcount === 5, 'Crew report matrix must sum QS ngày across teams for each date');
assert(matrices[0].teamTotals['id:t1']?.morning === 3 && matrices[0].teamTotals['id:t1']?.afternoon === 2 && matrices[0].teamTotals['id:t1']?.evening === 1 && matrices[0].teamTotals['id:t1']?.dailyHeadcount === 3, 'Crew report final row must sum every Team A shift/QS-day column');
assert(matrices[0].teamTotals['id:t2']?.morning === 2 && matrices[0].teamTotals['id:t2']?.afternoon === 2 && matrices[0].teamTotals['id:t2']?.dailyHeadcount === 2, 'Crew report final row must sum Team B independently');
assert(matrices[0].grandDailyHeadcount === 5, 'Crew report bottom-right total must equal total person-days across the selected range');
const crewReportText = buildCrewReportText({ rows: crewReportRows, startDate: '2026-09-22', endDate: '2026-09-23' });
assert(crewReportText.includes('Đội A: Sáng 0') && crewReportText.includes('Đội B: Chưa báo'), 'Crew report text must preserve 0 vs Chưa báo semantics');
assert(crewReportText.includes('Tổng QS/ngày: 5 người') && crewReportText.includes('TỔNG') && crewReportText.includes('Tổng lượt người-ngày: 5'), 'Crew report text must include per-day totals and the final multi-day total block');
const warehouseUi = read('src/components/WarehouseTab.tsx');
assert(warehouseUi.includes('onCreateMaterialCatalog') && warehouseUi.includes('resolveWarehouseMaterialCategory(') && warehouseUi.includes('category: finalMaterialCategory,') && warehouseUi.includes('Định mức hao phí chưa khai báo (0)') && !warehouseUi.includes("customMaterialCategory.trim() || 'Vật tư khác'"), 'Warehouse custom material must create a canonical catalog item with an explicitly selected existing/new category and zero/unconfigured norm metadata');
assert(warehouseUi.includes('createdMaterialId') && warehouseUi.includes('materialId: createdMaterialId'), 'Warehouse custom material transaction must link the newly created canonical materialId');
const offlineBannerUi = read('src/components/OfflineSyncBanner.tsx');
assert(offlineBannerUi.includes('data-hnl-offline-banner') && offlineBannerUi.includes('data-hnl-offline-safety-text') && offlineBannerUi.includes('data-hnl-offline-status-chip'), 'Offline banner must expose stable runtime safety-text/status hooks');
assert(offlineBannerUi.includes('bg-amber-50 text-amber-900 border-b border-amber-200') && !offlineBannerUi.includes('bg-amber-950'), 'Offline warning must use the light amber semantic surface');
assert(!offlineBannerUi.includes('className="truncate"'), 'Offline safety message must never be fully truncated on mobile');
assert(offlineBannerUi.includes('VIEWER chỉ được xem') && offlineBannerUi.includes('Bản dữ liệu') && offlineBannerUi.includes('chờ Firestore'), 'Offline banner must keep VIEWER safety, verified offline data and Firestore pending-write meaning visible');
assert(offlineBannerUi.includes('bg-emerald-50 text-emerald-700 border-b border-emerald-200'), 'Reconnect status must use the lighter semantic success surface');
const roomHighlightUi = read('src/components/RoomHighlightModal.tsx');
assert(workVolumeUi.includes('Tổng hợp tiến độ khối lượng & giá trị') && workVolumeUi.includes('Chưa khai báo đơn giá') && workVolumeUi.includes('Giá trị đã thực hiện') && workVolumeUi.includes('Object.entries(totals.byUnit)'), 'Work Volume summary must show the same physical quantities for every role and add financial values only as supplementary ADMIN information');
for (const source of [checklistUi, workVolumeUi]) {
  assert(!source.includes('🚨 Quá hạn') && !source.includes('⏰ Hạn hôm nay') && !source.includes('🔔 Còn {diffDays} ngày'), 'Due-date badges must not duplicate Lucide status icons with emoji.');
}
assert(!warehouseUi.includes('🚨 Cảnh Báo Vật Tư') && !warehouseUi.includes('⚠️ Cảnh báo định mức nhập kho'), 'Warehouse warning headings must not duplicate warning icons with emoji.');
assert(!offlineBannerUi.includes("'📶 Đã có kết nối Internet trở lại!'"), 'Reconnect banner must not duplicate the Wifi icon with an emoji.');
assert(!roomHighlightUi.includes('📐 Tùy chỉnh kích thước &amp; tọa độ'), 'Room dimension settings must not duplicate the section icon with an emoji.');
assert(!projectManager.includes('🔗 Chọn Tệp Trên Máy Để Liên Kết Auto-Save'), 'Project Manager link action must not duplicate its Lucide icon with an emoji.');

const hostedBrowserGolden = read('scripts/dev-hosted-browser-golden.mjs');
assert(hostedBrowserGolden.includes("supportedEntryTypes?.includes('longtask')") && hostedBrowserGolden.includes('Long Task >200ms'), 'Hosted browser Golden must measure warm interaction long tasks, not only shell/mount timing');
assert(hostedBrowserGolden.includes('seven Settings cards share one design system'), 'Hosted browser Golden must verify all seven Settings cards share one design system');
assert(hostedBrowserGolden.includes('seven Settings entries open in shared feature sheets'), 'Hosted browser Golden must verify all seven Settings entries open as feature sheets');
assert(hostedBrowserGolden.includes('Settings sheet close contract'), 'Hosted browser Golden must cover shared close behavior');
assert(hostedBrowserGolden.includes('X + Back + Escape + backdrop'), 'Hosted browser Golden must cover X, Android/browser Back, Escape and backdrop close paths');
assert(hostedBrowserGolden.includes('data-hnl-settings-sheet'), 'Hosted browser Golden must inspect the shared Settings sheet dialog');
assert(hostedBrowserGolden.includes('data-hnl-settings-sheet-backdrop'), 'Hosted browser Golden must inspect the Settings backdrop');
assert(hostedBrowserGolden.includes('must open as a fixed feature sheet'), 'Hosted browser Golden must lock feature-sheet geometry');
assert(hostedBrowserGolden.includes('Sync Center feature sheet keeps existing business controls'), 'Hosted browser Golden must retain Sync Center business/RBAC coverage');
assert(hostedBrowserGolden.includes('Settings page returns to normal responsive navigation after sheets close'), 'Hosted browser Golden must restore the correct desktop-left/mobile-bottom navigation after close');
assert(hostedBrowserGolden.includes('verifyPhoneSafeAreaViewportMatrix(browser)') && hostedBrowserGolden.includes('iphone-13-390') && hostedBrowserGolden.includes('iphone-landscape-844') && hostedBrowserGolden.includes('android-small-360'), 'Hosted Runtime Golden must cover representative phone sizes and landscape full-screen layouts');
assert(hostedBrowserGolden.includes("const syncSelector = '#sync-backup-card'"), 'Hosted browser Golden must target the stable Sync Center card');
assert(hostedBrowserGolden.includes("const restrictedBackupNotice = sheet.getByText('Sao lưu/khôi phục dữ liệu:'"), 'Hosted browser Golden must keep VIEWER fail-closed RBAC coverage inside the Sync Center sheet');
assert(!hostedBrowserGolden.includes('must expand inline, not become a fixed page/sheet'), 'Hosted browser Golden must not regress to the removed inline-expansion contract');

console.log('PASS ui-entry-ux-golden: shared Settings feature sheets, Material Need semantic quick-sort, Sync Center engine reuse, close/backdrop/history contract, Defect photo icon de-duplication and role-aware Runtime Golden rules are intact.');

const workVolumeTab = read('src/components/WorkVolumeTab.tsx');
const crewTab = read('src/components/CrewTabBase.tsx');
const imageViewer = read('src/components/ImageViewerModal.tsx');
const catalogTemplatePicker = read('src/components/CatalogTemplatePickerModal.tsx');

assert(workVolumeTab.includes('grid w-full grid-cols-[minmax(0,1fr)_auto] gap-2 sm:w-auto'), 'Work Volume mobile action toolbar must keep Add and compact Data Management on one row');
assert(workVolumeTab.includes('triggerLabel="Quản lý dữ liệu"') && workVolumeTab.includes("col-span-2 justify-self-end"), 'Work Volume Data Manager must stay compact when Add permission is unavailable');
assert(workVolumeTab.includes("const GLOBAL_WORK_SCOPE_LABEL = 'Toàn công trình';"), 'Work Volume must support a global floor scope');
assert(workVolumeTab.includes('Phạm vi tầng <span className="font-medium text-slate-400">(không bắt buộc)</span>'), 'Work Volume floor scope must be visibly optional');
assert(workVolumeTab.includes('inferWorkCategoryGroup') && workVolumeTab.includes("return 'Trần';") && workVolumeTab.includes("return 'Vách';"), 'Work Volume category group must be suggested from the typed title');
assert(!workVolumeTab.includes("setCategory('khung_tran')"), 'Work Volume create flow must not hard-code khung_tran as the default category');
assert(workVolumeTab.includes('currentItems={workVolumes.filter((item) => !item.deletedAt)}'), 'Work Volume templates must allow saving the current catalog');

assert(!crewTab.includes("subItems: ['Bắn tấm khung chìm', 'Bả matit 2 lớp']"), 'Crew create flow must not inject Bả matit as a fake default sub-item');
assert(!crewTab.includes("setTaskDescription(COMMON_TASKS[0])"), 'Crew create flow must not fabricate a generic task when no linked project work exists');
assert(crewTab.includes('const defaultFloorWork = createDefaultFloorWork(availableFloors[0]);'), 'Crew create flow must derive floor/category/sub-item suggestions from live project data');
assert(crewTab.includes('currentItems={teams.filter((team) => !team.deletedAt)}'), 'Team templates must allow saving the current team directory');
assert(crewTab.includes('border border-slate-200 bg-slate-50') && crewTab.includes('hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900') && crewTab.includes('<FileText className="h-4 w-4 shrink-0 text-slate-600" />'), 'Crew share report must be a neutral secondary action');
assert(!crewTab.includes('rounded-xl border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-extrabold text-emerald-700'), 'Crew share action must not use success-green styling');
const warehouseButtons = read('src/components/WarehouseTab.tsx');
const actionMenuButtons = read('src/components/ActionMenuButton.tsx');
assert(crewTab.includes('data-hnl-secondary-action-group="crew"') && warehouseButtons.includes('data-hnl-secondary-action-group="warehouse"'), 'Crew and Warehouse toolbars must opt in to one scoped secondary visual style');
assert(crewTab.includes('font-bold text-slate-700 transition hover:border-slate-300 hover:bg-slate-100') && warehouseButtons.includes('font-bold text-slate-700 transition hover:border-slate-300 hover:bg-slate-100'), 'Crew Copy/Share and Warehouse Catalog/Norm must share the same visual weight and hover tone');
assert(actionMenuButtons.includes('data-hnl-action-menu-trigger="true"') && read('src/components/DataManagementMenu.tsx').includes('triggerTone="secondary"'), 'Data button must use the shared neutral action trigger');
for (const token of ['height: 2.5rem;', 'font-weight: 700;', 'background-color: #f8fafc;', 'border-color: #e2e8f0;', 'box-shadow: none;']) {
  assert(hnlThemeCss.includes(token), `Secondary action theme missing ${token}`);
}
assert(hnlThemeCss.includes('html[data-hnl-theme="dark"] [data-hnl-secondary-action-group] > button'), 'Secondary toolbar must have dedicated dark contrast');
assert(hnlThemeCss.includes('[data-hnl-secondary-action-group] > button:focus-visible'), 'Secondary toolbar must keep visible keyboard focus');

assert(imageViewer.includes('RotateCw') && imageViewer.includes('Xoay ảnh sang trái 90 độ') && imageViewer.includes('Xoay ảnh sang phải 90 độ'), 'Shared image viewer must expose left/right 90-degree rotation');
assert(imageViewer.includes('rotate(${rotation}deg)'), 'Shared image viewer transform must apply rotation');
assert(catalogTemplatePicker.includes('currentItems?: any[];') && catalogTemplatePicker.includes('Lưu dữ liệu hiện tại thành mẫu'), 'Catalog template picker must expose saving the current project catalog as a reusable template');
assert(materialNormModal.includes('currentItems={activeMaterialNorms}'), 'Material Norm templates must allow saving the current norm catalog');

// Nested Settings regression: 6 sheets, lazy heavy panels and unsaved Catalog edits.
const nestedConfig = read('src/components/GoogleConfigTab.tsx');
const nestedCatalog = read('src/components/CatalogTemplateManager.tsx');
const nestedAccordion = read('src/components/SettingsAccordionCard.tsx');
const nestedFeatureSheet = read('src/components/SettingsFeatureSheet.tsx');
assert(nestedConfig.includes('id="catalog-template-manager-card"') && nestedConfig.includes('beforeClose={confirmCatalogClose}') && nestedConfig.includes('onDirtyChange={setCatalogDraftDirty}'), 'Catalog dirty-sheet close protection missing');
assert(nestedCatalog.includes('confirmDiscard') && nestedCatalog.includes('switchKind') && nestedCatalog.includes('switchTemplate') && nestedCatalog.includes('beforeunload'), 'Catalog unsaved draft navigation protection missing');
assert(nestedConfig.includes('id="system-sync-card"\n          lazy\n          unmountOnClose') && nestedConfig.includes('id="catalog-template-manager-card"\n        lazy\n        unmountOnClose'), 'Heavy nested Settings panels must lazy mount and unmount on close');
assert(nestedAccordion.includes('unmountOnClose ? open : hasOpened') && nestedFeatureSheet.includes('approvedHistoryCloseRef'), 'Settings sheet must respect close guards including Android Back');
const hostedGolden = read('scripts/dev-hosted-browser-golden.mjs');
assert(hostedGolden.includes('Catalog all 5 nested Settings tabs') && hostedGolden.includes('seven Settings cards share one design system'), 'Hosted Settings Golden must cover all 7 sheets and 5 nested Catalog tabs');


// Disclosure appearance: native pickers keep semantics; custom arrows follow actual state.
assert(hnlThemeCss.includes('select:not([multiple]):is(:not([size]),[size="1"])') &&
  hnlThemeCss.includes('--hnl-select-chevron:') &&
  hnlThemeCss.includes('padding-inline-end: 28px !important') &&
  hnlThemeCss.includes('@media (forced-colors: active)') &&
  hnlThemeCss.includes('details[open] > summary.hnl-native-disclosure::after'),
  'Native dropdowns and disclosure markers must have a consistent accessible chevron');
for (const [file, states] of [
  ['WarehouseTab.tsx', ['showMaterialStructureGroupPicker','showMaterialFloorPicker','showMaterialRoomPicker','showMaterialWorkCategoryPicker','showMaterialTeamPicker']],
  ['WorkVolumeTab.tsx', ['showDetailStructureGroupPicker','showDetailFloorPicker','showDetailRoomPicker','showDetailTeamPicker']],
  ['ExportPdfModal.tsx', ['showReportStructureGroupPicker','showReportFloorPicker','showReportRoomPicker','showReportTeamPicker']],
] as const) {
  const code = read('src/components/'+file);
  for (const state of states) {
    assert(code.includes('aria-expanded={'+state+'}') && code.includes('data-open={'+state+'} className="hnl-disclosure-chevron'),
      file+': dropdown indicator must reflect '+state);
  }
}
for (const file of ['FloorPlanDefectTab.tsx','FloorHighlightDirectDraw.tsx','WarehouseTab.tsx']) {
  assert(!/[▼▾▸▲▴]/.test(read('src/components/'+file)), file+': no text triangle dropdown arrows');
}
console.log('Dropdown / disclosure visual Golden PASS');


// Nested sheets: ensure every real toggle uses the same stable glyph rather than swapping SVGs.
for(const [file, states] of [
  ['RoomHighlightModal.tsx',['showColorPicker','showAdvancedHighlights','showMaterialEstimates','showDimensionSettings']],
  ['FloorPlanDefectTab.tsx',['showFloorProgressPanel','roomExpanded','!isCurrentGroupCollapsed']],
  ['WorkVolumeTab.tsx',['isFloorDropdownOpen']],
  ['SettingsAccordionCard.tsx',['open']],
  ['ExpandCollapseButton.tsx',['expanded']],
  ['ActionMenuButton.tsx',['open']],
] as const){
  const code=read('src/components/'+file);
  for(const state of states) assert(code.includes('data-open={'+state+'}'),file+': nested indicator must follow '+state);
}
assert(!read('src/components/RoomHighlightModal.tsx').includes('▶ Tiến độ thi công:'),'Static status labels must not look like expand arrows');
for(const file of ['ExportPdfModal.tsx','PrimaryDriveStatusCard.tsx']) assert(
  read('src/components/'+file).includes('hnl-disclosure-chevron h-4 w-4 text-slate-500 group-open:rotate-180'),
  file+': deep native summary must rotate without changing label layout');
console.log('Nested dropdown / disclosure source audit PASS');

const recoveryUser = { uid: 'uid-current', email: 'owner@example.test' };
const orphan: OwnerRecoverySnapshot = { projectId: 'P1', ...recoveryUser, info: { allowed:false, role:'VIEWER', isCloudSynced:false, isOwner:false, verification:'verified' } };
const showRecovery = (snapshot:OwnerRecoverySnapshot|null=orphan, pid='P1', user:typeof recoveryUser|null=recoveryUser, online=true, checking=false) => shouldShowOwnerRecovery(snapshot,pid,user,online,checking);
assert(showRecovery(), 'Verified missing/unowned root retains recovery path');
assert(!showRecovery(null), 'Unverified initial state must hide recovery');
assert(!showRecovery(orphan,'P1',recoveryUser,true,true), 'Loading must hide recovery');
assert(!showRecovery(orphan,'P1',recoveryUser,false), 'Offline must hide recovery');
assert(!showRecovery(orphan,'P2'), 'Different project must hide stale recovery');
assert(!showRecovery(orphan,'P1',{...recoveryUser,uid:'uid-changed'}), 'Different account must hide stale recovery');
assert(!showRecovery(orphan,'P1',null), 'Signed out must hide recovery');
assert(!showRecovery({...orphan,info:{...orphan.info,verification:'unavailable'}}), 'Unavailable cloud must hide recovery');
assert(!showRecovery({...orphan,info:{...orphan.info,projectDeleted:true}}), 'Deleted project must hide recovery');
for(const role of ['ADMIN','EDITOR','VIEWER'] as const) assert(!showRecovery({...orphan,info:{...orphan.info,allowed:true,role,isCloudSynced:true}}), 'Assigned '+role+' must hide recovery');
assert(!showRecovery({...orphan,info:{...orphan.info,isCloudSynced:true}}), 'Inactive member must hide recovery');
assert(!showRecovery({...orphan,info:{...orphan.info,ownerUid:'uid-other'}}), 'Other owner UID without email must hide recovery');
assert(!showRecovery({...orphan,info:{...orphan.info,ownerEmail:'other@example.test'}}), 'Other owner email must hide recovery');
const emailOwner:OwnerRecoverySnapshot={...orphan,info:{allowed:true,role:'ADMIN',isCloudSynced:true,isOwner:true,ownerEmail:'OWNER@example.test',ownerUid:'uid-old',verification:'verified'}};
assert(showRecovery(emailOwner), 'Verified matching owner email with old UID can recover');
assert(!showRecovery({...emailOwner,info:{...emailOwner.info,ownerUid:recoveryUser.uid}}), 'Normal verified owner must hide recovery');
assert(security.includes('shouldShowOwnerRecovery(') && security.includes('setOwnerRecoverySnapshot(null)') && security.includes("info.verification === 'verified'"), 'Recovery must depend on scoped verified snapshot');
assert(security.includes('Khôi phục quyền chủ dự án') && !security.includes('Xác minh lại quyền chủ dự án:'), 'Recovery copy must be concise');
console.log('OWNER RECOVERY VISIBILITY GOLDEN PASS');
