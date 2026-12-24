import './display-search-golden.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { quickGridHistoryShortcut } from '../src/utils/quickGridKeyboard.mjs';
const read = (name) => fs.readFileSync(name,'utf8');
const app = read('src/App.tsx');
const crew = read('src/components/CrewTabBase.tsx');
const volume = read('src/components/WorkVolumeTab.tsx');
const floorPlan = read('src/components/FloorPlanDefectTab.tsx');
const configSheet = read('src/components/SettingsAccordionCard.tsx');
const health = read('src/healthCenter/HealthCenterPanelBase.tsx');
const header = read('src/components/GoogleAuthHeader.tsx');
const warehouse = read('src/components/WarehouseTab.tsx');
const crewShare = read('src/components/CrewReportShareModal.tsx');
const voucher = read('src/components/WarehouseVoucherShareSheet.tsx');
const report = read('src/components/ExportPdfModal.tsx');
for (const marker of ['crew-detail','volume-detail','health-center','qlct_health_center_reopen_v1', 'qlct_crew_detail_return_v1', 'qlct_volume_detail_return_v1']) {
  assert.ok(app.includes(marker), `Missing contextual return in App: ${marker}`);
}
assert.ok(crew.includes("contextReturn: 'crew-detail'") && crew.includes('setSelectedTeamForDetail(team)'), 'Crew return restores the original modal');
assert.ok(volume.includes('onOpenRoomFromDetail') && volume.includes('setDetailVolumeTarget(item)'), 'Volume return restores selected breakdown');
assert.ok(!app.includes("window.setTimeout(() => window.dispatchEvent(new Event('qlct-health-center-return')), 60);\n    };\n    window.addEventListener('qlct-diagnostic-open-entity'") && app.includes("navigateToTab('config', true)"), 'Health return event cannot recursively redispatch or wipe multi-hop stack');
assert.ok(volume.includes('if (!isActive || !detailBreakdown) return'), 'Preserve volume filters until selected item breakdown is restored');
const teamExcelButton = crew.match(/<button\s+type="button"\s+data-hnl-team-statistics-excel="true"[\s\S]*?<\/button>/)?.[0] || '';
assert.ok(teamExcelButton.includes('min-h-11 w-full sm:w-28') &&
  teamExcelButton.includes('rounded-xl px-2 text-[13px] font-bold text-white') &&
  teamExcelButton.includes('bg-green-600 hover:bg-green-700') &&
  teamExcelButton.includes('<FileSpreadsheet className="h-4 w-4 shrink-0"') &&
  /\bExcel\s*<\/button>/.test(teamExcelButton) &&
  teamExcelButton.includes('onClick={() => handleExportTeamStats(team.name)}'),
  'Team Excel detail uses canonical green 112x44 desktop format, full mobile column, spreadsheet icon, short label and unchanged team export handler');
const teamCloseButton = crew.match(/<button\s+type="button"\s+data-hnl-team-statistics-close="true"[\s\S]*?<\/button>/)?.[0] || '';
assert.ok(teamCloseButton.includes('inline-flex h-11 w-11') &&
  teamCloseButton.includes('aria-label="Đóng thống kê đội"') &&
  teamCloseButton.includes('onClick={() => setSelectedTeamForDetail(null)}'),
  'Use one labeled 44px close action in the team header, not a duplicate footer button');
assert.equal((crew.match(/data-hnl-team-statistics-close="true"/g)||[]).length,1);
const actionsAt=crew.indexOf('data-hnl-team-statistics-actions="true"');
assert.ok(crew.indexOf('data-hnl-team-statistics-close="true"') < crew.indexOf('data-hnl-crew-team-modal-body="true"'));
assert.ok(crew.indexOf('data-hnl-crew-team-modal-body="true"') < actionsAt);
assert.ok(crew.indexOf('data-hnl-open-project-team-rates="team"',actionsAt)<crew.indexOf('data-hnl-team-statistics-excel="true"',actionsAt));
assert.ok(configSheet.includes('qlct-health-center-navigate-out') && configSheet.includes('qlct-health-center-return'), 'Health Center feature sheet reopen');
assert.ok(health.includes('buildHealthCenterNavigationRequest') && health.includes('qlct_health_center_return_state'), 'Canonical diagnostic navigation and filter return');
assert.ok((header.match(/bg-slate-800 hover:bg-slate-700 text-slate-100/g) || []).length >= 2 && !header.includes('bg-teal-700 hover:bg-teal-800'), 'Project and Reports buttons share secondary slate palette');
assert.ok(warehouse.includes('data-hnl-warehouse-catalog-table="auto-width"') && warehouse.includes('data-hnl-table-row-height="32"') && warehouse.includes('% Nhập/ĐM') && warehouse.includes("warehouseCatalogTab === 'material'"), 'Compact catalog, read-only import ratio');
assert.ok(crewShare.includes('bg-sky-600') && crewShare.includes('bg-green-600') && report.includes('bg-green-600'), 'Crew/report format palette');
assert.ok(voucher.includes('bg-sky-600') && voucher.includes('bg-green-600'), 'Warehouse voucher format palette');

// Linked Căn/Defect/Health-Center screens must expose exactly one source-aware
// return control. A second fixed-position control previously covered mobile UI
// after dismissing the room/defect dialog with X.
assert.equal((app.match(/<ContextBackButton\b/g) || []).length, 1, 'App shows only one contextual back control');
assert.ok(!app.includes('data-hnl-context-floating-return'), 'no duplicate fixed mobile return overlay');
assert.ok(app.includes('data-hnl-cross-module-return="true"') && app.includes('sticky top-0 z-[65]'), 'single source-aware return stays visible on deep-scroll admin/config pages');
assert.ok(warehouse.includes('onHeaderBack={catalogHistory ? returnToCatalogHistoryParent : undefined}') && warehouse.includes('data-hnl-warehouse-catalog-scroll'), 'Warehouse nested history returns in the sticky sheet header and restores table scroll');
assert.ok(volume.includes('data-hnl-volume-detail-scrollbody="true"') && volume.includes('detailReturnViewRef'), 'Volume-to-room return restores scroll and focused room');
assert.ok(app.includes('onClick={handleContextReturn}'), 'single top return restores the originating module');
// FloorPlan direct Defect detail is a close action, not a cross-module back action.
// Preserve the contextual label only when the parent has a real return handler;
// avoid a second competing X alongside the sticky dismiss action.
const defectDetailHeader = floorPlan.slice(floorPlan.indexOf('{/* Defect Detail & Control Modal */}'), floorPlan.indexOf('{/* Overdue / Progress Banner */}'));
assert.ok(defectDetailHeader.includes('contextReturnLabel && onContextReturn && (') &&
  defectDetailHeader.includes('data-hnl-defect-context-back="true"') &&
  defectDetailHeader.includes('← Quay lại {contextReturnLabel}'),
  'Defect detail only shows a contextual return when a real source/return callback exists');
assert.ok(defectDetailHeader.includes('data-hnl-defect-detail-dismiss="primary"') &&
  defectDetailHeader.includes('aria-label="Đóng chi tiết Defect"') &&
  defectDetailHeader.includes('<X className="w-5 h-5" />') &&
  defectDetailHeader.includes('p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100') &&
  defectDetailHeader.includes('sticky top-0'),
  'Defect modal uses the same small top-right X button as Room instead of a text close button');
assert.ok(!defectDetailHeader.includes("'✕ Đóng'") &&
  !defectDetailHeader.includes('Đóng chi tiết</button>'),
  'Defect header must not show verbose local close text');
assert.equal((defectDetailHeader.match(/onClick={closeDefectDetail}/g) || []).length, 2,
  'Defect modal has conditional context-return and one icon dismiss, without duplicate X buttons');
assert.ok(floorPlan.includes('if (onContextReturn) onContextReturn()') && floorPlan.includes('Lưu &amp; Đóng'),
  'Defect modal must preserve existing contextual return and save/close action');

// All three business tables share the same compact 32px row size on PC and mobile;
// linked detail buttons remain intact, and the report export actions have one size.
assert.equal((warehouse.match(/data-hnl-table-row-height="32"/g) || []).length, 2, 'Warehouse catalog and material needs tables use 32px rows');
assert.equal((volume.match(/data-hnl-table-row-height="32"/g) || []).length, 1, 'Volume detail uses 32px rows');
assert.ok(warehouse.includes('data-hnl-warehouse-filter-layout="responsive-one-row"') && warehouse.includes('lg:grid-cols-[15rem_minmax(0,1fr)_auto]') && warehouse.includes('xl:grid-cols-[17rem_minmax(0,1fr)_auto]') && warehouse.includes('lg:flex-nowrap'), 'Desktop warehouse voucher type, search and date range share one line');
const primaryToolbar = warehouse.slice(warehouse.indexOf('data-hnl-warehouse-primary-toolbar="type-search-dates"'), warehouse.indexOf('data-hnl-warehouse-kind-sort="responsive-toolbar"'));
const primaryOrder = ["setFilterType('all')", "setFilterType('in')", "setFilterType('out')", 'data-hnl-warehouse-voucher-search="true"', 'data-hnl-warehouse-date-from="true"', 'data-hnl-warehouse-date-to="true"'].map((marker) => primaryToolbar.indexOf(marker));
assert.ok(primaryOrder.every((at) => at >= 0) && primaryOrder.every((at, idx) => idx === 0 || at > primaryOrder[idx - 1]), 'Warehouse voucher type → search → date range stays in that desktop order');
assert.ok(primaryToolbar.includes('aria-label="Xóa lọc ngày"') && primaryToolbar.includes("setWarehouseFromDate(''); setWarehouseToDate('');"), 'Clear date action remains accessible and resets both dates');

assert.ok(warehouse.includes('h-8 min-h-8 min-w-10') && volume.includes('h-8 min-h-8 rounded-md'), 'Linked catalog/volume entries have same 32px height on all viewports');
for (const format of ['text', 'pdf', 'xlsx']) {
  const start = report.indexOf('data-hnl-report-format="'+format+'"');
  assert.ok(start > 0, 'Report action '+format+' exists');
  const end = report.indexOf('</button>', start);
  const btn = report.slice(start, end);
  assert.ok(btn.includes('min-h-10') && btn.includes('text-xs font-bold') && !btn.includes('min-h-12') && !btn.includes('text-sm font-bold'), 'Report '+format+' uses compact 40px action and 12px text');
}

// 2026-10-17: four UI/Warehouse handoff requirements without changing cloud schema.
const floorHeaderStart = floorPlan.indexOf('title="Quản lý Khu/Khối, đổi tên');
const floorHeaderGroup = floorPlan.slice(floorHeaderStart - 750, floorHeaderStart);
assert.ok(floorHeaderStart > 0 && floorHeaderGroup.includes('sm:grid-flow-col') && !floorHeaderGroup.includes('sm:border-l'),
  'PC FloorPlan management action must not have a decorative left divider');
const volumeToolbar = volume.slice(volume.indexOf('data-hnl-volume-filter-sort="responsive-toolbar"') - 100, volume.indexOf('{hasStructureManageAccess && volSortBy !==', volume.indexOf('data-hnl-volume-filter-sort="responsive-toolbar"')));
assert.ok(volumeToolbar.includes('lg:flex-row') && volumeToolbar.includes('lg:items-center') && volumeToolbar.includes('data-hnl-volume-category-filters="true"') && volumeToolbar.includes('data-hnl-volume-sort-controls="true"') && volumeToolbar.includes('<QuickSortBar'),
  'WorkVolume type filters and quick sort must be siblings in one responsive desktop toolbar');
const warehouseToolbar = warehouse.slice(warehouse.indexOf('data-hnl-warehouse-kind-sort="responsive-toolbar"') - 100, warehouse.indexOf('{/* Transaction List */}'));
assert.ok(warehouseToolbar.includes('lg:flex-row') && warehouseToolbar.includes('lg:items-center') && warehouseToolbar.includes('data-hnl-warehouse-kind-filter={key}') && warehouseToolbar.includes('data-hnl-warehouse-sort-controls="true"') && warehouseToolbar.includes('<QuickSortBar'),
  'Warehouse kind filters and quick sort must be siblings in one responsive desktop toolbar');
assert.ok(warehouse.includes('data-hnl-add-material="true"') && warehouse.includes('data-hnl-new-material-name="true"') && warehouse.includes('data-hnl-select-existing-material="true"') && !warehouse.includes('Tên vật tư khác'),
  'Warehouse must replace legacy free-name field with explicit add/select material controls');
assert.ok(warehouse.includes("itemKind === 'material' && hasNormManageAccess && !isAddingMaterial") && warehouse.includes("setIsAddingMaterial(editingKind === 'material' && !matched)") && warehouse.includes('&& !editingKeepsIdentity'),
  'New material must remain ADMIN-only and preserve editing unlinked historical vouchers');
assert.ok(warehouse.includes('inventorySaveInFlightRef.current = true;\n      try {\n        createdMaterialId = await onCreateMaterialCatalog'),
  'New material catalog creation must be guarded against rapid duplicate submissions');
assert.ok(warehouse.includes('normalizeMaterialSearch(norm.materialName) === normalizeMaterialSearch(finalMaterialName)') && warehouse.includes('existingMaterial || exactNormMaterialIds.length > 0'),
  'New material flow must reject duplicate matching name/unit identities');

// 2026-10-17: Voucher material/equipment create actions use exactly the same
// readable caption size, icon dimensions and tap height on PC/mobile.
const materialAddAction = warehouse.match(/<button\s+type="button"\s+data-hnl-add-material="true"[\s\S]*?<\/button>/)?.[0] || '';
const equipmentAddStart = warehouse.indexOf('Thêm thiết bị mới', warehouse.indexOf('data-hnl-add-material="true"'));
const equipmentAddAction = warehouse.slice(warehouse.lastIndexOf('<button', equipmentAddStart), warehouse.indexOf('</button>', equipmentAddStart) + '</button>'.length);
assert.ok(materialAddAction && equipmentAddStart > 0 && equipmentAddAction, 'Voucher add material/equipment actions exist');
for (const btn of [materialAddAction, equipmentAddAction]) {
  assert.ok(btn.includes('inline-flex min-h-8 items-center gap-1 text-[11px] font-bold'),
    'Voucher material/equipment add actions share min-h-8 and 11px caption');
  assert.ok(btn.includes('<Plus className="h-3.5 w-3.5" />'),
    'Voucher add action icons are the same size');
}

// PC V3.5: nested dialogs must escape the blurred, scrolling settings sheet.
const viewportPortal = read('src/components/ViewportModalPortal.tsx');
const projectDialogs = read('src/components/ProjectManagerModal.tsx');
const normDialogs = read('src/components/MaterialNormModal.tsx');
const mergeDialogs = read('src/components/ConflictMergeModal.tsx');
assert.ok(viewportPortal.includes('createPortal(children, document.body)') && viewportPortal.includes("typeof document === 'undefined'"),
  'Viewport portal uses document.body without breaking SSR');
for (const condition of ['showConflictModal && pendingImportData','multiProjectSyncState',
  'canBackup && deletingCloudBackupTarget','showJsonScopePicker','exportedFileInfo','importedFileInfo','pendingEncryptedPayload']) {
  const start = projectDialogs.indexOf('{' + condition + ' && (');
  const end = projectDialogs.indexOf('\n      )}', start);
  assert.ok(start >= 0 && end > start && projectDialogs.slice(start, end).includes('<ViewportModalPortal>') &&
    projectDialogs.slice(start, end).includes('</ViewportModalPortal>'), 'Unportaled project overlay: ' + condition);
}
assert.ok(projectDialogs.includes('data-hnl-viewport-overlay="json-export-scope"') && projectDialogs.includes('handleExportJsonForScope()') && projectDialogs.includes("inline ? 'w-full'"),
  'JSON scope has full-viewport overlay without changing export or inline project behavior');
assert.ok(mergeDialogs.includes('z-[320]') && normDialogs.includes('z-[330]'),
  'Nested merge and delete overlays have global stacking above their parents');
assert.ok(normDialogs.includes('<ViewportModalPortal>') && normDialogs.includes('if (await onDeleteNorm(deletingNormTarget.id)) setDeletingNormTarget(null);') &&
  normDialogs.includes('if (await onDeleteMultipleNorms(idsToDelete))') &&
  normDialogs.includes('{hasManageAccess && deletingNormTarget && ('),
  'Material norm UI and existing ADMIN delete action preserved');
assert.ok(report.includes('<ViewportModalPortal>') && report.includes('max-h-[calc(100dvh-1rem)]') &&
  report.includes('data-hnl-report-fixed-header="true"') && report.includes('data-hnl-report-scrollbody="true"') &&
  !report.includes('sticky top-0 z-20') && report.includes('overflow-hidden border border-slate-100 shadow-2xl'),
  'Report header must remain outside the independently scrolling options; no sticky padding gap');
const actionMenuPortal = read('src/components/ActionMenuButton.tsx');
assert.ok(normDialogs.includes('data-hnl-overlay-stack="elevated"') &&
  actionMenuPortal.includes('elevatedModalMenu') && actionMenuPortal.includes('z-[360]') &&
  actionMenuPortal.includes('z-[170]') && actionMenuPortal.includes('z-[359]'),
  'Inside elevated modal, Add/Equipment action menu must receive clicks without affecting normal global menus');
// Keep report filter typography legible and consistent at 1024/1280/1440px and high DPI.
const reportFilterStart = report.indexOf('data-hnl-pc-v32-region="report-filters"');
const reportFilterEnd = report.indexOf('{/* Sorting for each report section.', reportFilterStart);
assert.ok(reportFilterStart > 0 && reportFilterEnd > reportFilterStart,
  'Report scope filters exist before report sorting');
const reportFilterUi = report.slice(reportFilterStart, reportFilterEnd);
assert.ok(!reportFilterUi.includes('text-[9.5px]') && !reportFilterUi.includes('text-[10px]'),
  'No tiny 9.5px or 10px typography inside report filters');
assert.equal((reportFilterUi.match(/<(?:select|input)\b[^\n]*?className="[^"]*text-xs/g) || []).length, 7,
  'All 3 Defect selects and 4 date inputs use the same 12px font');
// Compact two-group dates: no forced tall labels, four original state/handlers,
// exact accessible names and consistent 12px subheading/captions.
for (const [ariaLabel, state, setter] of [
  ['Defect tạo từ ngày', 'defectCreatedFrom', 'setDefectCreatedFrom'],
  ['Defect tạo đến ngày', 'defectCreatedTo', 'setDefectCreatedTo'],
  ['Hoàn thành từ ngày', 'defectCompletedFrom', 'setDefectCompletedFrom'],
  ['Hoàn thành đến ngày', 'defectCompletedTo', 'setDefectCompletedTo'],
]) {
  assert.ok(reportFilterUi.includes('aria-label="' + ariaLabel + '" value={' + state + '}') &&
    reportFilterUi.includes('onChange={(e) => ' + setter + '(e.target.value)}'),
    'Date filter remains accessible and keeps existing state and handler: ' + ariaLabel);
}
const dateGridStart = reportFilterUi.indexOf('data-hnl-report-defect-dates="compact-groups"');
const dateGridUi = reportFilterUi.slice(dateGridStart);
assert.ok(dateGridStart > 0 && dateGridUi.includes('grid-cols-1 gap-2.5 lg:grid-cols-2') &&
  dateGridUi.includes('role="group" aria-label="Ngày tạo Defect"') &&
  dateGridUi.includes('role="group" aria-label="Ngày hoàn thành"') &&
  (dateGridUi.match(/<input type="date"/g) || []).length === 4 &&
  (dateGridUi.match(/min-w-0 w-full rounded-xl/g) || []).length === 4 &&
  (dateGridUi.match(/className="grid grid-cols-1 gap-2 sm:grid-cols-2"/g) || []).length === 2 &&
  !dateGridUi.includes('min-h-9'),
  'Two compact date groups preserve four inputs without forced caption height');
assert.ok(reportFilterUi.includes('mb-2 text-xs font-extrabold text-slate-600">Defect trong phạm vi trên') &&
  reportFilterUi.includes('mb-1 text-xs font-semibold leading-4 text-slate-600">Ngày tạo Defect') &&
  reportFilterUi.includes('mb-1 text-xs font-semibold leading-4 text-slate-600">Ngày hoàn thành') &&
  (reportFilterUi.match(/mb-1 block text-xs font-medium leading-4 text-slate-600/g) || []).length === 4 &&
  reportFilterUi.includes('text-xs font-extrabold text-indigo-600 hover:text-indigo-800'),
  'Defect subheading and all date labels share 12px with hierarchy by weight only');
const reportCss = read('src/styles/desktopWorkspaceCompact.css');
assert.ok(!reportCss.includes('.mb-2.text-xs,') &&
  reportCss.includes('[data-hnl-pc-v32-region="report-filters"]'),
  'Desktop styling must not enlarge the Defect subheading to 14px');
assert.ok(reportFilterUi.includes('text-[11px] leading-relaxed text-slate-500'),
  'Explanatory footnote uses the same 11px typography with readable line-height');
// Compact PC actions and label hierarchies are opt-in; no PDF print/template changes.
const deepFormCss = read('src/styles/desktopWorkspaceCompact.css');
const warehouseVoucher = read('src/components/WarehouseTab.tsx');
for (const token of ['item-kind', 'voucher-type']) {
  assert.ok(warehouseVoucher.includes(`data-hnl-v35-voucher-toggle="${token}"`) &&
    deepFormCss.includes('[data-hnl-v35-voucher-toggle]'), `Voucher toggle ${token} compact PC-only`);
}
assert.ok(floorPlan.includes('data-hnl-pc-v35-actions="floor-manage-add"') &&
  deepFormCss.includes('[data-hnl-pc-v35-actions="floor-manage-add"]'),
  'Floor manager action bar compact while preserving floor-add modal and Android');
assert.ok(report.includes('data-hnl-report-typography="sort-order"') &&
  report.includes('data-hnl-report-typography="page-layout"') &&
  deepFormCss.includes('[data-hnl-report-typography="page-layout"]'),
  'Report scopes/sorting/page typography use a scoped PC font hierarchy');
console.log('REPORT FILTER TYPOGRAPHY GOLDEN PASS');

// PC V3.5: report sorting and PDF paper controls must match the readable
// scope filters above. These assertions are presentation-only; do not alter
// report sorting, selected values, export callbacks or RBAC semantics.
const reportSortStart = report.indexOf('{/* Sorting for each report section.');
const reportSortEnd = report.indexOf('{/* Report Content Checkboxes */}', reportSortStart);
assert.ok(reportSortStart >= reportFilterEnd && reportSortEnd > reportSortStart,
  'Report sorting panel must remain after scope filters');
const reportSortUi = report.slice(reportSortStart, reportSortEnd);
assert.equal((reportSortUi.match(/<select\b[^\n]*className="[^"\n]*text-xs font-semibold/g) || []).length, 7,
  'All seven per-section report sorting selectors use 12px text');
assert.equal((reportSortUi.match(/<span className="block text-xs font-bold text-slate-600">/g) || []).length, 7,
  'All seven per-section sorting field labels use 12px text');
assert.ok(reportSortUi.includes('px-3 py-2.5 text-sm font-extrabold') &&
  reportSortUi.includes('px-3 pb-3 text-[11px] leading-relaxed'),
  'Sorting section title is 14px and appendix-order explanation is 11px');
assert.ok(!reportSortUi.includes('text-[10px]') && !reportSortUi.includes('text-[9.5px]'),
  'Report sorting panel does not regress to tiny captions');
const reportPaperStart = report.indexOf('{/* Tùy chỉnh nâng cao */}', reportSortEnd);
const reportPaperEnd = report.indexOf('<label className="flex items-center gap-2 cursor-pointer select-none text-xs font-medium">', reportPaperStart);
const reportPaperUi = report.slice(reportPaperStart, reportPaperEnd);
assert.ok(reportPaperStart > reportSortEnd && reportPaperEnd > reportPaperStart,
  'PDF paper layout options must remain in the advanced group');
assert.equal((reportPaperUi.match(/<select\b[^\n]*|<select\s*\n/g) || []).length, 2,
  'Keep paper size and orientation selects');
assert.equal((reportPaperUi.match(/className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold"/g) || []).length, 2,
  'Both PDF paper controls use 12px text');
assert.equal((reportPaperUi.match(/text-xs font-semibold text-slate-600/g) || []).length, 2,
  'Both paper-control labels use 12px text');
assert.ok(!reportPaperUi.includes('text-[10px]'), 'PDF paper layout has no tiny captions');
assert.ok(deepFormCss.includes('/* Report typography: main section titles 14px; Defect subheading and') &&
  deepFormCss.includes('field captions 12px; auxiliary descriptions 11px'),
  'Desktop PC typography aligns Defect subheading and captions at 12px');
console.log('REPORT SORTING / PDF LAYOUT TYPOGRAPHY GOLDEN PASS');
// HNL QLTC common drawing standard (19/10/2026): Căn/Phòng rectangles
// must be square-cornered in draft SVG, drag preview, and saved SVG overlay.
// This is presentation-only: x/y/width/height and selection handlers are intact.
const floorSvgDrawing = floorPlan.slice(
  floorPlan.indexOf('{/* SVG OVERLAY FOR HIGHLIGHT SHAPES & LIVE DRAWINGS */}'),
  floorPlan.indexOf('{/* INTERACTIVE DRAG & RESIZE HANDLES OVERLAY */}')
);
const originalRoomDrawing = floorSvgDrawing.split('{/* Optional stage areas are paint-only overlays:')[0];
assert.equal((originalRoomDrawing.match(/<rect\b/g) || []).length, 3,
  'Pending draft, two-point preview, and saved room each render a rectangle independently of optional stage overlays');
assert.ok(!/\brx\s*=|\bry\s*=/.test(floorSvgDrawing),
  'Rectangular room overlays have four square corners');
assert.ok(floorPlan.includes('bg-amber-400/30 backdrop-blur-[1px]') &&
  !floorPlan.includes('bg-amber-400/30 rounded-xl'),
  'HTML dragging rectangle stays square-cornered like the saved SVG');
console.log('FLOORPLAN RECTANGLE FOUR SQUARE CORNERS GOLDEN PASS');





console.log('PC DEEP VIEWPORT OVERLAY GOLDEN PASS');

console.log('UI RETURN AND PALETTE GOLDEN: PASS');

// When CI runs the UI regression gate, exercise the modern PC module-level layout too.
await import('./desktop-workspace-v2-golden.mjs');

// Quick Edit Undo/Redo keyboard contract: only staged drafts, not native text editing.
const quickGridCode = read('src/components/QuickEditGridModal.tsx');
const key = (key, extra={}) => quickGridHistoryShortcut({key, ctrlKey:true, targetTagName:'TD', ...extra});
assert.equal(key('z'), 'undo');
assert.equal(key('Z'), 'undo');
assert.equal(key('y'), 'redo');
assert.equal(key('z', {shiftKey:true}), 'redo');
assert.equal(key('z', {ctrlKey:false, metaKey:true}), 'undo');
assert.equal(key('z', {ctrlKey:false}), null);
assert.equal(key('z', {altKey:true}), null);
assert.equal(key('y', {targetTagName:'INPUT'}), null, 'Do not steal search/toolbar input undo');
assert.equal(key('z', {targetTagName:'INPUT', inGridCell:true}), 'undo', 'Cell inputs use grid draft undo');
assert.equal(key('y', {targetTagName:'INPUT', inGridCell:true}), 'redo', 'Cell inputs use grid draft redo');
assert.equal(key('z', {targetTagName:'TEXTAREA'}), null);
assert.equal(key('z', {isContentEditable:true}), null);
assert.equal(key('z', {isComposing:true}), null);
assert.ok(quickGridCode.includes('onKeyDown={handleGridHistoryKeyDown}') &&
  quickGridCode.includes("action === 'undo' && undoStack.length") &&
  quickGridCode.includes("action === 'redo' && redoStack.length") &&
  quickGridCode.includes('inGridCell: Boolean(target?.closest?'), 'Quick Edit wires safe keyboard history to its draft state');
assert.ok(quickGridCode.includes('rows === lastHydratedRowsRef.current') &&
  quickGridCode.includes('lastHydratedRowsRef.current = rows'),
  'Undoing to a clean draft must not erase the Redo stack unless canonical rows changed');
console.log('QUICK GRID CTRL+Z / CTRL+Y HISTORY GOLDEN PASS');

// PC V3.5 — deep action groups must be compact ONLY in modern PC, without
// changing callbacks, form semantics, mobile selection cards or access rights.
const deepCompactCss = read('src/styles/desktopWorkspaceCompact.css');
for (const [path, names] of [
  ['src/components/RoomHighlightModal.tsx', ['room-save', 'room-preset']],
  ['src/components/MaterialNormModal.tsx', ['norm-save']],
  ['src/components/WarehouseTab.tsx', ['warehouse-save']],
  ['src/components/WorkVolumeTab.tsx', ['volume-save']],
  ['src/components/CrewTabBase.tsx', ['crew-save']],
  ['src/components/ChecklistTab.tsx', ['checklist-save']],
  ['src/components/FloorPlanDefectTab.tsx', ['defect-save', 'floor-add']],
  ['src/components/ProjectManagerModal.tsx', ['drive-sync']],
  ['src/components/GoogleConfigTab.tsx', ['trash-record']],
]) {
  const ui = read(path);
  for (const name of names) {
    assert.ok(ui.includes('data-hnl-pc-v35-actions="' + name + '"'), path + ': action marker ' + name);
    assert.ok(deepCompactCss.includes('[data-hnl-pc-v35-actions="' + name + '"]'), 'Scoped PC CSS: ' + name);
  }
}
// PR #298 already normalized these two buttons; never duplicate selectors.
assert.ok(read('src/components/NotificationCenterModal.tsx').includes('data-hnl-notification-open-chat="true"') &&
  read('src/components/GoogleConfigTab.tsx').includes('data-hnl-project-settings-save="true"') &&
  deepCompactCss.includes('[data-hnl-notification-open-chat="true"]') &&
  deepCompactCss.includes('[data-hnl-project-settings-save="true"]'),
  'Existing PC project-save and notification-chat sizing from PR #298 remains intact');
assert.ok(deepCompactCss.includes('@media (min-width: 1024px)') &&
  deepCompactCss.includes('html[data-hnl-pc-workspace="modern"]') &&
  deepCompactCss.includes('flex: 0 0 auto') && deepCompactCss.includes('width: auto'),
  'Deep modal actions must not stretch and must not recolor classic/mobile buttons');
assert.ok(deepCompactCss.includes('[data-hnl-report-export-actions="true"] [role="group"][aria-label="Nội dung, PDF và Excel"]'),
  'PDF/Excel/text report actions retain three independent compact buttons');
const warehouseGridUi = read('src/components/WarehouseTab.tsx');
assert.match(warehouseGridUi, /data-hnl-pc-v3-inner="warehouse-catalog-grid"[^>]*>\s*<div data-hnl-warehouse-catalog-scroll="true"/,
  'Warehouse table outline and scroll viewport are separate layers');
assert.ok(warehouseGridUi.includes("document.querySelector<HTMLElement>('[data-hnl-warehouse-catalog-scroll=\"true\"]')") &&
  warehouseGridUi.includes('data-hnl-catalog-in-history') &&
  warehouseGridUi.includes('data-hnl-catalog-out-history') &&
  warehouseGridUi.includes('data-hnl-catalog-open-master'),
  'Warehouse nested entry/return still restores position on the original scroll marker');
assert.ok(deepCompactCss.includes('max-height: min(58vh, 680px)') &&
  deepCompactCss.includes('scrollbar-gutter: stable') &&
  read('src/components/MaterialNormModal.tsx').includes('hasManageAccess') &&
  read('src/components/GoogleConfigTab.tsx').includes("disabled={userRole !== 'ADMIN'}"),
  'Scroll boundaries and ADMIN-only mutations remain guarded');
console.log('PC V3.5 DEEP ACTION COMPACT + WAREHOUSE SCROLL FRAME GOLDEN PASS');

// When returning from Material Norm / Equipment Master, the catalogue sheet
// remounts: restoring only the sheet body loses the table's own scroll position.
// Protect both axes and keep the original focus/key and history return behavior.
assert.ok(warehouseGridUi.includes('const catalogTableScrollReturnRef = useRef<{ top: number; left: number } | null>(null)') &&
  warehouseGridUi.includes('top: scrollTable?.scrollTop ?? 0') &&
  warehouseGridUi.includes('left: scrollTable?.scrollLeft ?? 0') &&
  warehouseGridUi.includes('table.scrollTop = tableScroll.top') &&
  warehouseGridUi.includes('table.scrollLeft = tableScroll.left') &&
  warehouseGridUi.includes('catalogTableScrollReturnRef.current = null'),
  'Warehouse master detail return must restore its independent vertical/horizontal table scroll');
// Screenshot regression: Item kind and voucher type share one six-column PC row,
// while non-PC / classic still use the original stacked touch layout.
for (const [token, group] of [['item-kind', 'item-kind'], ['voucher-type', 'voucher-type']]) {
  assert.match(warehouseGridUi, new RegExp(`data-hnl-v35-voucher-group="${group}" className="lg:col-span-3 min-w-0"`),
    `${group} must occupy half of the same PC voucher row`);
  assert.ok(warehouseGridUi.includes(`data-hnl-v35-voucher-toggle="${token}"`), `${token} retains original buttons`);
}
const voucherScreenCss = read('src/styles/desktopWorkspaceCompact.css');
assert.ok(voucherScreenCss.includes('/* HNL PC V3.5 warehouse voucher layout') &&
  voucherScreenCss.includes('[data-hnl-v35-voucher-group]') &&
  voucherScreenCss.includes('[data-hnl-v35-voucher-product-header="true"]') &&
  voucherScreenCss.includes('@media (min-width: 1024px)'),
  'Voucher selector cards and nearby add-item control are desktop-only');
assert.ok(warehouseGridUi.includes('data-hnl-v35-voucher-product-header="true"') &&
  warehouseGridUi.includes('setItemKind(kind)') && warehouseGridUi.includes("setType('in')") &&
  warehouseGridUi.includes("setType('out')") && warehouseGridUi.includes('hasNormManageAccess') &&
  warehouseGridUi.includes('setIsNewEquipment(true)') && warehouseGridUi.includes('data-hnl-pc-v35-actions="warehouse-save"'),
  'Original item switching, issue type, permissions, new-equipment and save handlers must remain');
console.log('PC V3.5 WAREHOUSE VOUCHER ONE-ROW SELECTOR GOLDEN PASS');

console.log('WAREHOUSE MASTER RETURN SCROLL POSITION GOLDEN PASS');


// PC V3.5 entry-trigger completion after PR #302: keep modern-PC launch cards
// compact without changing the touch layouts, card state or portaled sheets.
const entryCompactCss = read('src/styles/desktopWorkspaceCompact.css');
const settingsAccordionCode = read('src/components/SettingsAccordionCard.tsx');
const managerCode = read('src/components/ProjectManagerModal.tsx');
const floorCode = read('src/components/FloorPlanDefectTab.tsx');
const warehouseCode = read('src/components/WarehouseTab.tsx');
assert.ok(settingsAccordionCode.includes('data-hnl-settings-sheet-card={sheetKey}') &&
  settingsAccordionCode.includes('<SettingsFeatureSheet') &&
  entryCompactCss.includes('html[data-hnl-pc-workspace="modern"] [data-hnl-settings-sheet-card]') &&
  entryCompactCss.includes('width: 100%;') &&
  !entryCompactCss.includes('width: min(100%, 600px);'),
  'Settings entry navigation remains aligned full-width; only nested action buttons compact');
for (const marker of ['manage-structure', 'add-structure-group']) {
  assert.ok(floorCode.includes(`data-hnl-pc-v35-trigger="${marker}"`) &&
    entryCompactCss.includes(`[data-hnl-pc-v35-trigger="${marker}"]`),
    `Floor structure action ${marker} has scoped compact treatment`);
}
assert.ok(warehouseCode.includes('data-hnl-primary-action="warehouse-create"') &&
  entryCompactCss.includes('[data-hnl-primary-action="warehouse-create"]') &&
  warehouseCode.includes('data-hnl-pc-v35-actions="warehouse-save"'),
  'Warehouse Create and already-patched voucher footer remain separate controls');
for (const marker of ['json-export', 'json-import', 'json-paste-restore', 'autosave-permission', 'autosave-link']) {
  assert.ok(managerCode.includes(`data-hnl-pc-v35-trigger="${marker}"`) &&
    entryCompactCss.includes(`[data-hnl-pc-v35-trigger="${marker}"]`),
    `Backup or AutoSave PC action ${marker} is opt-in compact`);
}
assert.ok(entryCompactCss.includes('@media (min-width: 1024px)') &&
  entryCompactCss.includes('html[data-hnl-pc-workspace="modern"]') &&
  settingsAccordionCode.includes('onClick={(event) => {') &&
  settingsAccordionCode.includes('setSheetOpen(!openRef.current)') &&
  settingsAccordionCode.includes('aria-haspopup="dialog"'),
  'Mobile/classic and Settings sheet open/history/keyboard behaviors remain unchanged');
console.log('HNL PC V3.5 ENTRY CARDS + DEEP ACTIONS AUDIT GOLDEN PASS');
// Section 02: command buttons inside nested Sync/Health sheets, not the
// Settings launch rows, are the opt-in compact targets on modern desktop.
assert.ok(managerCode.includes('data-hnl-pc-v35-actions="json-transfer"') &&
  managerCode.includes('data-hnl-pc-v35-trigger="cloud-resync"') &&
  managerCode.includes('data-hnl-pc-v35-actions="drive-sync"') &&
  entryCompactCss.includes('[data-hnl-pc-v35-actions="json-transfer"]') &&
  entryCompactCss.includes('[data-hnl-pc-v35-trigger="cloud-resync"]') &&
  entryCompactCss.includes('[data-hnl-health-export-actions="true"]') &&
  health.includes('data-hnl-health-export-actions="true"') &&
  entryCompactCss.includes('[data-hnl-settings-sheet="system-sync-card"]'),
  'Data & Sync nested JSON, Drive, cloud and Health export commands are compact');
assert.ok(entryCompactCss.includes('/* PC V3.5 Data & Sync follow-up:') &&
  entryCompactCss.includes('min-width: 1024px') &&
  entryCompactCss.includes('white-space: normal;') &&
  configSheet.includes('data-hnl-settings-sheet-card={sheetKey}') &&
  !managerCode.includes('data-hnl-pc-v35-trigger="cloud-resync"\n                        onClick'),
  'Only scoped modern-PC action appearance changes, not event callbacks or mobile choices');
console.log('HNL PC V3.5 DATA & SYNC ENTRY ALIGNMENT + NESTED ACTIONS PASS');


// PC V3.5 screenshot follow-up: Settings choice groups inside portaled sheets
// must size to their content. Buttons remain unchanged on mobile/classic.
const configChoiceUi = read('src/components/GoogleConfigTab.tsx');
const configChoiceCss = read('src/styles/desktopWorkspaceCompact.css');
for (const sheet of ['formatting-settings-card', 'image-quality-card']) {
  assert.ok(configChoiceUi.includes(`id="${sheet}"`) &&
    configChoiceCss.includes(`[data-hnl-settings-sheet="${sheet}"]`),
    `Settings feature sheet ${sheet} must have a stable, CSS-scoped identity`);
}
for (const choice of ['number-format', 'date-format', 'image-quality']) {
  assert.ok(configChoiceUi.includes(`data-hnl-pc-v35-choice-grid="${choice}"`) &&
    configChoiceUi.includes(`data-hnl-pc-v35-choice-card="${choice}"`) &&
    configChoiceCss.includes(`[data-hnl-pc-v35-choice-grid="${choice}"]`) &&
    configChoiceCss.includes(`[data-hnl-pc-v35-choice-card="${choice}"]`),
    `Settings choice group ${choice} must be compact only on PC`);
}
assert.ok(configChoiceUi.includes("handleNumberFormatChange('dot_comma')") &&
  configChoiceUi.includes("handleNumberFormatChange('comma_dot')") &&
  configChoiceUi.includes('handleDateFormatChange(opt.id as DateFormatPreset)') &&
  configChoiceUi.includes('handleImageQualityChange(group.kind, preset)') &&
  configChoiceCss.includes('@media (min-width: 1024px)') &&
  configChoiceCss.includes('html[data-hnl-pc-workspace="modern"]'),
  'Formatting and image-quality handlers preserved with modern-PC-only scope');
console.log('PC V3.5 SETTINGS FORMAT / IMAGE QUALITY COMPACT GOLDEN PASS');


// Screenshot follow-up: smaller, vertically centered preference feature-sheets
// and compact two-button floor view toggles, without changing their behavior.
const uiSheetCss = read('src/styles/desktopWorkspaceCompact.css');
const floorView = read('src/components/FloorPlanDefectTab.tsx');
for (const key of ['formatting-settings-card', 'image-quality-card']) {
  assert.ok(uiSheetCss.includes(`[data-hnl-settings-sheet="${key}"]`),
    `Scoped compact geometry missing for ${key}`);
}
assert.ok(uiSheetCss.includes('PC V3.5 follow-up after real Windows screenshot review.') &&
  uiSheetCss.includes('top: 50dvh;') && uiSheetCss.includes('max-height: calc(100dvh - 48px);') &&
  uiSheetCss.includes('[data-hnl-pc-v35-choice-grid="date-format"]') &&
  uiSheetCss.includes('repeat(4, minmax(0, 1fr))') &&
  uiSheetCss.includes('[data-hnl-pc-v35-choice-card="image-quality"]'),
  'Desktop preference sheets must fit their content with readable choices');
assert.ok(floorView.includes('data-hnl-pc-v35-view-modes="floorplan"') &&
  uiSheetCss.includes('[data-hnl-pc-v35-view-modes="floorplan"]') &&
  uiSheetCss.includes('display: inline-flex;') &&
  floorView.includes("currentMode === 'highlight' ? 'all' : 'highlight'") &&
  floorView.includes("currentMode === 'defect' ? 'all' : 'defect'") &&
  floorView.includes('setIsDefectPinPlacementMode(false);'),
  'Floorplan desktop compact toggle must retain both original view/reset handlers');
console.log('HNL PC V3.5 PREFERENCE SHEETS + FLOORPLAN TOGGLE FOLLOW-UP GOLDEN PASS');


// View-mode selector and Section 02 share one modern-PC row. Classic/mobile
// still use the original stacking and both mode handlers remain unchanged.
const floorRowSource = read('src/components/FloorPlanDefectTab.tsx');
const floorRowCss = read('src/styles/desktopWorkspaceCompact.css');
assert.ok(floorRowSource.includes('data-hnl-pc-v35-section-row="floor-drawing" className="flex flex-col gap-4"') &&
  floorRowSource.indexOf('data-hnl-pc-v35-section-row="floor-drawing"') < floorRowSource.indexOf('data-hnl-pc-v35-view-modes="floorplan"') &&
  floorRowSource.indexOf('data-hnl-pc-v35-view-modes="floorplan"') < floorRowSource.indexOf('data-hnl-v3-section="02"') &&
  floorRowSource.includes('</div>{/* End floor drawing section header + view controls */}') &&
  floorRowCss.includes('[data-hnl-pc-v35-section-row="floor-drawing"]') &&
  floorRowCss.includes('display: flex;') && floorRowCss.includes('flex-direction: row;') &&
  floorRowCss.includes('order: 1;') &&
  floorRowCss.includes('@media (min-width: 1024px)') &&
  floorRowSource.includes("currentMode === 'highlight' ? 'all' : 'highlight'") &&
  floorRowSource.includes("currentMode === 'defect' ? 'all' : 'defect'"),
  'PC modern section 02 aligns view controls right without affecting classic/mobile mode toggles');
console.log('PC V3.5 FLOOR DRAWING HEADING + MODE TOGGLES GOLDEN PASS');


// PC V3.6: compact room status controls are presentation-only. The original
// bulk and item status handlers, save semantics and acceptance guard remain.
const roomStatusSource = read('src/components/RoomHighlightModal.tsx');
const roomStatusCss = read('src/styles/desktopWorkspaceCompact.css');
assert.equal((roomStatusSource.match(/data-hnl-pc-v36-room-status="bulk"/g) || []).length, 2,
  'Both bulk progress and inspection rows must have a compact PC marker');
assert.equal((roomStatusSource.match(/data-hnl-pc-v36-room-status="item"/g) || []).length, 2,
  'Both item progress and inspection rows must have a compact PC marker');
assert.equal((roomStatusSource.match(/grid grid-cols-3 gap-1(?:\.5)?(?: mb-1\.5)?/g) || []).length >= 4, true,
  'Original responsive three-column classes remain for classic/mobile');
assert.ok(roomStatusSource.includes("handleUpdateSubItem(item.id, { status: st })") &&
  roomStatusSource.includes("handleUpdateSubItem(item.id, { inspectionStatus: st })") &&
  roomStatusSource.includes("disabled={st === 'Đạt nghiệm thu' && item.status !== 'Đã hoàn thành'}") &&
  roomStatusSource.includes("applyProgressPatch(s, { status: st })") &&
  roomStatusSource.includes("applyProgressPatch(s, { inspectionStatus: st })"),
  'Room status/acceptance handlers and safety guard are unchanged');
const statusLayoutCss = roomStatusCss.slice(roomStatusCss.indexOf('/* PC V3.6: Căn/Phòng'));
assert.ok(statusLayoutCss.startsWith('/* PC V3.6: Căn/Phòng') &&
  statusLayoutCss.includes('@media (min-width: 1024px)') &&
  statusLayoutCss.includes('html[data-hnl-pc-workspace="modern"]') &&
  statusLayoutCss.includes('[data-hnl-pc-v36-room-status] > button') &&
  statusLayoutCss.includes('width: fit-content;') &&
  statusLayoutCss.includes('flex-wrap: wrap;') &&
  statusLayoutCss.includes('min-height: 32px;'),
  'Room status compact geometry must remain modern PC only with full-width fallbacks intact');
console.log('PC V3.6 ROOM PROGRESS/INSPECTION COMPACT GOLDEN PASS');

// PC V3.6 / V4.0: Crew and warehouse thumbnails use capped responsive square
// frames in Modern PC. Defect, Classic/mobile and photo cloud semantics stay intact.
const photoPickerSource = read('src/components/PhotoAttachmentPicker.tsx');
const warehousePhotoSource = read('src/components/WarehouseTab.tsx');
const thumbnailCss = read('src/styles/desktopWorkspaceCompact.css');
assert.ok(photoPickerSource.includes("entityType === 'crewRecord' || entityType === 'inventory' ? 'crew-warehouse' : undefined") &&
  photoPickerSource.includes('className="w-full h-full object-cover"') &&
  photoPickerSource.includes("entityType: 'crewRecord' | 'defect' | 'chat' | 'inventory'"),
  'The thumbnail marker applies only to Crew and Warehouse; Defect stays unchanged');
assert.ok(warehousePhotoSource.includes('data-hnl-pc-v36-photo-thumbnails="warehouse-draft"') &&
  warehousePhotoSource.includes('URL.createObjectURL(file)') &&
  warehousePhotoSource.includes('URL.revokeObjectURL(url)') &&
  warehousePhotoSource.includes('data-hnl-warehouse-staged-photos="true"'),
  'Warehouse staged photos remain local and revocable; only layout is tagged');
const thumbnailCssBlock = thumbnailCss.slice(thumbnailCss.indexOf('/* PC V4.0: Crew/Warehouse galleries'));
assert.ok(thumbnailCssBlock.startsWith('/* PC V4.0: Crew/Warehouse galleries') &&
  thumbnailCssBlock.includes('@media (min-width: 1024px)') &&
  thumbnailCssBlock.includes('html[data-hnl-pc-workspace="modern"]') &&
  thumbnailCssBlock.includes('grid-template-columns: repeat(auto-fill, minmax(104px, clamp(104px, 9vw, 120px)));') &&
  thumbnailCssBlock.includes('width: 100%;') &&
  thumbnailCssBlock.includes('height: auto;') &&
  thumbnailCssBlock.includes('aspect-ratio: 1 / 1;') &&
  thumbnailCssBlock.includes('object-fit: cover;'),
  'Photo thumbnail frames reflow at bounded 104–120px sizes and crop without distortion');
console.log('PC V3.6 PHOTO THUMBNAIL GOLDEN PASS');


// PC V3.7: real Windows EXE screenshots show the *outside* room-card status
// badges stretched across each work item. Previous V3.6 fix targeted only
// RoomHighlightModal; this marker is deliberately limited to FloorPlanDefectTab.
const outsideRoomCards = read('src/components/FloorPlanDefectTab.tsx');
const outsideRoomCss = read('src/styles/desktopWorkspaceCompact.css');
assert.equal((outsideRoomCards.match(/data-hnl-pc-v37-room-card-status="outer"/g) || []).length, 3,
  'Outer room cards: subitem status pair and both legacy fallback pairs must be scoped');
assert.equal((outsideRoomCards.match(/className="grid grid-cols-2 gap-1 text-\[10px\]"/g) || []).length, 3,
  'Classic/mobile keep the original grid for the three outside-card pairs');
const outsideRule = outsideRoomCss.slice(outsideRoomCss.indexOf('/* PC V3.7: Outside room-card statuses'));
assert.ok(outsideRule.startsWith('/* PC V3.7: Outside room-card statuses') &&
  outsideRule.includes('@media (min-width: 1024px)') &&
  outsideRule.includes('html[data-hnl-pc-workspace="modern"]') &&
  outsideRule.includes('[data-hnl-pc-v37-room-card-status="outer"] > :is(span, button)') &&
  outsideRule.includes('display: flex;') &&
  outsideRule.includes('flex-wrap: wrap;') &&
  outsideRule.includes('width: max-content;') &&
  outsideRule.includes('max-width: 100%;') &&
  outsideRule.includes('flex: 0 0 auto;') &&
  outsideRule.includes('white-space: normal;'),
  'PC Modern outer room-card badges must fit text, not stretch to half-card width');
assert.ok(outsideRoomCards.includes('handleCycleFrame(e, room)') &&
  outsideRoomCards.includes('handleCycleFrameInspection(e, room)') &&
  outsideRoomCards.includes('handleCycleBoard(e, room)') &&
  outsideRoomCards.includes('handleCycleBoardInspection(e, room)') &&
  outsideRoomCards.includes("sub.status === 'Đã hoàn thành'") &&
  outsideRoomCards.includes("sub.inspectionStatus === 'Đạt nghiệm thu'"),
  'Existing outside-room statuses and fallback click handlers remain unchanged');
console.log('PC V3.7 OUTER ROOM CARD STATUS GOLDEN PASS');


// PC V3.8: photo edit/delete actions in Crew and Warehouse must not inherit
// the global form min-height:36px that stretches icons in 104px thumbnails.
const v38PhotoPicker = read('src/components/PhotoAttachmentPicker.tsx');
const v38Warehouse = read('src/components/WarehouseTab.tsx');
const v38DesktopCss = read('src/styles/desktopWorkspaceCompact.css');
const v38GlobalCss = read('src/styles/desktopWorkspace.css');
assert.ok(v38GlobalCss.includes('button:not([disabled]) { min-height: 36px; }'),
  'Root-cause global 36px form button rule remains active for real form buttons');
assert.ok(v38PhotoPicker.includes("data-hnl-pc-v38-photo-actions={entityType === 'crewRecord' || entityType === 'inventory' ? 'crew-warehouse' : undefined}") &&
  v38PhotoPicker.includes("data-hnl-pc-v36-photo-thumbnails={entityType === 'crewRecord' || entityType === 'inventory' ? 'crew-warehouse' : undefined}") &&
  v38PhotoPicker.includes('onClick={(e) => handleStartEditPhoto(photo, e)}') &&
  v38PhotoPicker.includes('onClick={(e) => handleDeletePhoto(photo.id, e)}') &&
  v38PhotoPicker.includes('<Pencil className="w-3 h-3" />') &&
  v38PhotoPicker.includes('<X className="w-3.5 h-3.5" />') &&
  v38PhotoPicker.includes('!readOnly && url && ('),
  'Existing Defect/crew/warehouse photo handlers and permissions are preserved, action scope Crew/Warehouse only');
assert.ok(v38Warehouse.includes('data-hnl-pc-v38-draft-delete="true"') &&
  v38Warehouse.includes('<span data-hnl-pc-v38-draft-glyph="true">✕</span>') &&
  v38Warehouse.includes('<X data-hnl-pc-v38-draft-icon="true" className="hidden h-3.5 w-3.5" aria-hidden="true" />') &&
  v38Warehouse.includes('onClick={() => onChange(files.filter((_, j) => j !== i))}') &&
  v38Warehouse.includes('URL.createObjectURL(file)') &&
  v38Warehouse.includes('URL.revokeObjectURL(url)'),
  'Warehouse draft keeps staged-file remove behavior, fallback Classic/mobile glyph and safe blob URLs');
const v38PhotoRules = v38DesktopCss.slice(v38DesktopCss.indexOf('/* PC V3.8: Crew/Warehouse photo action overlays'));
assert.ok(v38PhotoRules.startsWith('/* PC V3.8: Crew/Warehouse photo action overlays') &&
  v38PhotoRules.includes('@media (min-width: 1024px)') &&
  v38PhotoRules.includes('html[data-hnl-pc-workspace="modern"]') &&
  v38PhotoRules.includes('[data-hnl-pc-v38-photo-actions="crew-warehouse"] > button') &&
  v38PhotoRules.includes('button[data-hnl-pc-v38-draft-delete="true"]') &&
  v38PhotoRules.includes('min-height: 22px;') &&
  v38PhotoRules.includes('max-height: 22px;') &&
  v38PhotoRules.includes('width: 22px;') &&
  v38PhotoRules.includes('height: 22px;') &&
  v38PhotoRules.includes('width: 12px;') &&
  v38PhotoRules.includes('height: 14px;') &&
  v38PhotoRules.includes('aspect-ratio: 1 / 1;') &&
  v38PhotoRules.includes('span[data-hnl-pc-v38-draft-glyph]') &&
  v38PhotoRules.includes('svg[data-hnl-pc-v38-draft-icon]') &&
  !v38PhotoRules.includes('!important'),
  'Only PC Modern photo overlays override the global button rule; icon aspect ratios remain unchanged');
assert.ok(!v38PhotoPicker.includes('data-hnl-pc-v38-photo-actions="defect"') &&
  v38DesktopCss.includes('grid-template-columns: repeat(auto-fill, minmax(104px, clamp(104px, 9vw, 120px)));'),
  'Defect photo picker stays unchanged; Crew/Warehouse squares reflow within 104–120px');
console.log('PC V3.8 CREW/WAREHOUSE PHOTO ACTION PARITY GOLDEN PASS');


// PC V3.9: compact redraw tools *inside* RoomHighlightModal dimension/geometry
// settings; do not target the outside room-status controls or any canvas tools.
const v39RoomSource = read('src/components/RoomHighlightModal.tsx');
const v39CompactCss = read('src/styles/desktopWorkspaceCompact.css');
assert.equal((v39RoomSource.match(/data-hnl-pc-v39-room-redraw-tools="true"/g) || []).length, 1,
  'Exactly one redraw-tool row inside room dimension settings should be marked');
assert.ok(v39RoomSource.includes('data-hnl-pc-v39-room-redraw-tools="true" className="grid grid-cols-3 gap-2"') &&
  v39RoomSource.includes('Tùy chỉnh kích thước &amp; tọa độ') &&
  v39RoomSource.includes("onStartRedraw2Point(roomItem, 'freehand');") &&
  v39RoomSource.includes("onStartRedraw2Point(roomItem, 'polygon');") &&
  v39RoomSource.includes("onStartRedraw2Point(roomItem, '2point');") &&
  v39RoomSource.includes('onClose();') &&
  v39RoomSource.includes('!structureReadOnly && roomItem && onStartRedraw2Point'),
  'Original draw action handlers and permissions, and Classic/mobile grid, must remain intact');
const v39Rules = v39CompactCss.slice(v39CompactCss.indexOf('/* PC V3.9: the redraw-tool selection'));
assert.ok(v39Rules.startsWith('/* PC V3.9: the redraw-tool selection') &&
  v39Rules.includes('@media (min-width: 1024px)') &&
  v39Rules.includes('html[data-hnl-pc-workspace="modern"]') &&
  v39Rules.includes('[data-hnl-pc-v39-room-redraw-tools="true"] > button') &&
  v39Rules.includes('display: flex;') &&
  v39Rules.includes('flex-wrap: wrap;') &&
  v39Rules.includes('flex: 0 0 auto;') &&
  v39Rules.includes('width: max-content;') &&
  v39Rules.includes('flex-direction: row;') &&
  v39Rules.includes('white-space: nowrap;') &&
  !v39Rules.includes('!important'),
  'Three room redraw tool buttons should be compact on Modern PC only');
assert.ok(v39RoomSource.includes('• Điểm góc 1 (trái - trên):') &&
  v39RoomSource.includes('• Điểm góc 2 (phải - dưới):') &&
  v39RoomSource.includes('value={Number((x + width).toFixed(2))}') &&
  v39RoomSource.includes('value={Number((y + height).toFixed(2))}'),
  'Room coordinate inputs still read original geometry and are untouched');
console.log('PC V3.9 ROOM REDRAW TOOL COMPACT GOLDEN PASS');


// PC V4.0: adaptively fill available rows with bounded square photos. The
// previously fixed 104px grid and height must not be reintroduced. Keep V3.8
// edit/delete overlays and the local-only Warehouse voucher draft intact.
const v40GalleryCss = read('src/styles/desktopWorkspaceCompact.css');
const v40Picker = read('src/components/PhotoAttachmentPicker.tsx');
const v40Warehouse = read('src/components/WarehouseTab.tsx');
const v40Grid = v40GalleryCss.slice(v40GalleryCss.indexOf('/* PC V4.0: Crew/Warehouse galleries'),
  v40GalleryCss.indexOf('/* PC V3.7: Outside room-card statuses'));
assert.ok(v40Grid.includes('@media (min-width: 1024px)') &&
  v40Grid.includes('html[data-hnl-pc-workspace="modern"] [data-hnl-pc-v36-photo-thumbnails]') &&
  v40Grid.includes('grid-template-columns: repeat(auto-fill, minmax(104px, clamp(104px, 9vw, 120px)));') &&
  v40Grid.includes('justify-content: start;') &&
  v40Grid.includes('width: 100%;') &&
  v40Grid.includes('height: auto;') &&
  v40Grid.includes('aspect-ratio: 1 / 1;') &&
  v40Grid.includes('object-fit: cover;') &&
  !v40Grid.includes('height: 104px;') &&
  !v40Grid.includes('grid-template-columns: repeat(auto-fill, 104px);'),
  'PC Modern Crew/Warehouse gallery reflows with square 104–120px capped tracks');
assert.ok(v40Picker.includes("entityType === 'crewRecord' || entityType === 'inventory' ? 'crew-warehouse' : undefined") &&
  v40Picker.includes('className="grid grid-cols-3 sm:grid-cols-4 gap-2"') &&
  v40Picker.includes('onClick={(e) => handleStartEditPhoto(photo, e)}') &&
  v40Picker.includes('onClick={(e) => handleDeletePhoto(photo.id, e)}') &&
  v40Picker.includes('!readOnly && url && (') &&
  v40Warehouse.includes('data-hnl-pc-v36-photo-thumbnails="warehouse-draft"') &&
  v40Warehouse.includes('onClick={() => onChange(files.filter((_, j) => j !== i))}') &&
  v40Warehouse.includes('URL.revokeObjectURL(url)') &&
  v40GalleryCss.includes('min-height: 22px;') &&
  v40GalleryCss.includes('max-height: 22px;'),
  'Defect and Classic/mobile remain original; Crew/Warehouse permissions, edit/remove and 22px buttons stay intact');
console.log('PC V4.0 RESPONSIVE PHOTO GRID GOLDEN PASS');

// Canonical arithmetic field presentation: raw formula on focus, result on blur.
const formulaDisplayCode = read('src/components/ExpressionDisplayInput.tsx');
const mathNumberInputCode = read('src/components/MathNumberInput.tsx');
const warehouseFormCode = read('src/components/WarehouseTab.tsx');
const workVolumeFormCode = read('src/components/WorkVolumeTab.tsx');
const materialNormFormCode = read('src/components/MaterialNormModal.tsx');
const roomHighlightFormCode = read('src/components/RoomHighlightModal.tsx');
assert.ok(formulaDisplayCode.includes('!focused && calculated !== null') &&
  formulaDisplayCode.includes('value={displayed}') &&
  formulaDisplayCode.includes('setFocused(true)') &&
  formulaDisplayCode.includes('setFocused(false)'),
'Existing raw formulas are only visually evaluated on blur, never overwritten by the display');
assert.ok(mathNumberInputCode.includes('formulaRef.current = formula') &&
  mathNumberInputCode.includes('setText(preserved)') &&
  mathNumberInputCode.includes('onExpressionChange?.(formula || undefined)'),
'Numeric-only MathNumberInput preserves formulas during its lifetime and permits durable ownership');
assert.ok(quickGridCode.includes("column.type === 'number' && column.allowExpression ? (") &&
  quickGridCode.includes('<ExpressionDisplayInput'), 'Quick Edit uses shared expression view only for allowed numeric cells');
assert.ok(workVolumeFormCode.includes('<ExpressionDisplayInput') && warehouseFormCode.includes('<ExpressionDisplayInput') &&
  materialNormFormCode.includes('<ExpressionDisplayInput') && roomHighlightFormCode.includes('<RoomQuantityCalculator') &&
  read('src/components/RoomQuantityCalculator.tsx').includes('<ExpressionDisplayInput') &&
  read('src/components/RoomQuantityCalculator.tsx').includes('resolvedValue='),
'Work Volume, Warehouse, Norm and Floor Plan formula forms use the shared view');
assert.ok(!roomHighlightFormCode.includes('[catName]: formatDecimal(parsed)'),
'Room formula must not be discarded on blur');
console.log('ARITHMETIC INPUT PRESENTATION GOLDEN PASS');


// Unified export/share format buttons: do not let PC dialogs stretch beyond their content.
for (const [file, count] of [
  ['src/components/WarehouseReportActions.tsx', 4],
  ['src/components/WarehouseVoucherShareSheet.tsx', 4],
  ['src/components/CrewReportShareModal.tsx', 3],
  ['src/components/ExportPdfModal.tsx', 3],
  ['src/healthCenter/HealthCenterPanelBase.tsx', 3],
]) {
  const source = read(file);
  assert.ok(source.includes('data-hnl-export-format-group="true"') &&
    source.includes(`data-hnl-export-format-count="${count}"`),
  `Export action marker must be shared in ${file}`);
}
assert.ok(entryCompactCss.includes('/* HNL QLTC — a shared PC size for export/share format buttons.') &&
  entryCompactCss.includes('flex-wrap: wrap;') &&
  entryCompactCss.includes('width: 112px;') &&
  entryCompactCss.includes('min-height: 44px;'),
  'PC export buttons are uniform 112x44px and wrap inside narrow dialogs');
console.log('UNIFIED EXPORT FORMAT BUTTONS GOLDEN PASS');


// Nested dark-screen brand regression. HNL blue must not become purple from the
// late-loaded darkmode-final.css stylesheet; semantic violet status is separate.
const hnlDarkCss = read('public/darkmode-final.css');
const hnlBaseCss = read('src/index.css');
assert.ok(read('index.html').includes('href="/darkmode-final.css"'), 'Dark mode override remains active');
assert.ok(hnlDarkCss.includes('.text-indigo-950 { color: var(--hnl-primary-on-dark) !important; }'),
  'All legacy indigo labels/icons in dark mode use the configured readable HNL brand color');
assert.ok(!hnlDarkCss.includes('.text-indigo-950 { color: #a5b4fc !important; }'),
  'Dark brand text must not be the former hardcoded lavender');
for (const family of ['bg-indigo-50/', 'bg-indigo-100/', 'border-indigo-100/', 'border-indigo-200/']) {
  assert.ok(hnlDarkCss.includes('[class*="' + family + '"]'), 'Missing nested brand selector ' + family);
}
assert.ok(hnlDarkCss.includes('background-color: color-mix(in srgb, var(--hnl-primary) 24%, var(--hnl-dark-surface))'),
  'Nested brand cards use the HNL color token in dark mode');
assert.ok(hnlBaseCss.includes('.bg-indigo-50 { background-color: color-mix(in srgb, var(--hnl-primary) 24%, var(--hnl-dark-surface))'),
  'Base and nested brand background shades stay synchronized');
assert.ok(hnlDarkCss.includes('border-color: color-mix(in srgb, var(--hnl-primary-on-dark) 48%, transparent)'),
  'Nested brand outlines must not become purple');
assert.ok(hnlDarkCss.includes('color-mix(in srgb, var(--hnl-primary) 32%, var(--hnl-dark-surface))'),
  'Active project gradient follows brand blue');
assert.ok(hnlDarkCss.includes('.text-purple-900 { color: #c4b5fd !important; }') &&
  hnlDarkCss.includes('.text-amber-900') && hnlDarkCss.includes('.text-emerald-900') &&
  hnlDarkCss.includes('.text-red-900'), 'Semantic category/warning/status palettes preserved');
assert.ok(read('src/components/HomeDashboard.tsx').includes('Mở nhanh dự án đang làm'),
  'Home quick-open function untouched by theme patch');
console.log('HNL DARK MODE NESTED BRAND BLUE GOLDEN: PASS');

// PC Home modern intentionally retains the classic DOM; its extra toolbar must
// still obey dark mode even though modern-workspace selectors skip the Home tab.
const pcHomeCss = read('src/styles/desktopWorkspace.css');
const pcHomeHeader = read('src/components/DesktopWorkspaceHeader.tsx');
assert.ok(app.includes("data-hnl-pc-home-modern={visibleTab === 'home' && desktopWorkspaceMode === 'modern'"),
  'Home modern-mode scope marker must remain on the app shell');
assert.ok(pcHomeHeader.includes('data-hnl-pc-home-actions="true"') && pcHomeHeader.includes('onOpenSecurity') && pcHomeHeader.includes('onOpenNotifications'),
  'Home toolbar actions and callback wiring remain mounted');
for (const suffix of ['.hnl-pc-home-actions {', '.hnl-pc-home-actions > button {', '.hnl-pc-home-actions > button:hover {']) {
  assert.ok(pcHomeCss.includes('html[data-hnl-theme="dark"] [data-hnl-pc-home-modern="true"] ' + suffix),
    'Missing Home-only dark style: ' + suffix);
}
assert.match(pcHomeCss, /html\[data-hnl-theme="dark"\] \[data-hnl-pc-home-modern="true"\] \.hnl-pc-home-actions \{[^}]*background: var\(--hnl-dark-surface\)/,
  'Home PC toolbar must not retain the light-mode white background');
assert.match(pcHomeCss, /html\[data-hnl-theme="dark"\] \[data-hnl-pc-home-modern="true"\] \.hnl-pc-home-actions > button \{[^}]*background: var\(--hnl-dark-surface-raised\)/,
  'Home PC toolbar buttons must not retain the light-mode background');
console.log('HNL HOME PC DARK TOOLBAR GOLDEN: PASS');

// PC dark palette covers additional hard-coded light surfaces (warehouse/AI).
const compactPcCss = read('src/styles/desktopWorkspaceCompact.css');
assert.ok(pcHomeCss.includes('PC dark audit: remove hard-coded white gradient/hover surfaces') &&
  pcHomeCss.includes('html[data-hnl-theme="dark"] [data-hnl-desktop-design="modern"] [data-hnl-pc-module="ai-workspace"] > .hnl-ai-hero') &&
  pcHomeCss.includes('var(--pc-card) 74%'),
  'PC dark AI hero cannot end in white');
assert.ok(compactPcCss.includes('PC dark audit: warehouse voucher group') &&
  compactPcCss.includes('html[data-hnl-theme="dark"][data-hnl-pc-workspace="modern"] [data-hnl-pc-v3-form="warehouse"] [data-hnl-v35-voucher-group]') &&
  compactPcCss.includes('background: var(--hnl-deep-subtle);') &&
  compactPcCss.includes('var(--hnl-deep-surface)'),
  'PC dark warehouse voucher controls cannot be forced to light gray/blue');
console.log('HNL PC MODERN DARK SURFACES GOLDEN: PASS');

// 2026-11-08: Team detail -> original daily crew record -> context Back.
// Only view state may change; a team with explicit foreign teamId must not leak.
assert.ok(!crew.includes('data-hnl-open-team-crew-history="true"') &&
  !crew.includes('onClick={() => openTeamCrewLog(team, displayedTeamLogs[0])}') &&
  crew.includes('data-hnl-team-log-open={log.id}') &&
  crew.includes('onClick={() => openTeamCrewLog(team, log)}') &&
  crew.includes('Xem nhật ký →'),
  'Team log history must open the selected record directly without a redundant first-record shortcut');
assert.ok(crew.includes('existing.teamId && existing.teamId !== team.id') &&
  crew.includes('resolveTeamId(existing.teamId,existing.teamName,canonicalTeamResolver) !== team.id') &&
  crew.includes('item.dataset.crewRecordId === crewLogDrilldown.recordId'),
  'Team log navigation must guard record identity and prevent wrong-team/source navigation');
assert.ok(crew.includes('setSelectedDate(existing.date)') &&
  crew.includes("setActiveSubTab('logs')") &&
  crew.includes('setSelectedTeamForDetail(null)'),
  'Opening a team log must select its real day and reveal the daily diary');
assert.ok(crew.includes('data-hnl-crew-log-return="true"') &&
  crew.includes('onClick={returnFromTeamCrewLog}') &&
  crew.includes('setSelectedDate(crewLogDrilldown.previousDate)') &&
  crew.includes('setActiveSubTab(crewLogDrilldown.previousSubTab)') &&
  crew.includes("setDetailModalTab('logs')") &&
  crew.includes('setSelectedTeamForDetail(team)'),
  'Back must restore the previous date, subtab and same-team log detail');
assert.ok(crew.includes('visibleDayRecords') &&
  crew.includes('resolveTeamId(record.teamId,record.teamName,canonicalTeamResolver) === drilledTeam.id') &&
  crew.includes('buildTeamResolver(teams)') &&
  crew.includes('canDelete && !crewLogDrilldown') &&
  crew.includes('useEffect(() => { setCrewLogDrilldown(null); }, [projectId]);'),
  'Drilldown must be project-scoped, team-filtered and hide bulk delete actions');
console.log('TEAM CREW ORIGINAL-LOG NAVIGATION AND RETURN GOLDEN PASS');


// DEV 2026-11-09: Desktop rail compacts only by viewport height, leaving the mobile bar intact.
const desktopNav = read('src/components/BottomNav.tsx');
const desktopCss = read('src/index.css');
assert.ok(desktopNav.includes('data-hnl-nav-surface="desktop"') && desktopNav.includes('data-hnl-desktop-primary-nav="true"') && desktopNav.includes('data-hnl-desktop-footer="true"'),
  'Desktop rail sections must remain independently targetable');
assert.ok(desktopNav.includes('data-hnl-nav-surface="mobile"') && desktopNav.includes("forceDesktopRail ? 'hidden' : 'lg:hidden'"),
  'Mobile bottom bar and desktop force-rail behavior must remain intact');
const desktopSpaceRule = desktopCss.slice(desktopCss.indexOf('/* DEV 2026-11-09: distribute unused vertical rail space between visible tabs.'));
assert.ok(desktopSpaceRule.includes('[data-hnl-nav-surface="desktop"] [data-hnl-desktop-primary-nav="true"]'), 'only desktop primary rail is justified');
assert.ok(desktopSpaceRule.includes('justify-content: space-evenly;'), 'free vertical space must be shared across tabs instead of leaving a large blank area above fixed footer');
assert.ok(desktopSpaceRule.includes('justify-content: flex-start;'), 'tiny window must keep start alignment for overflow scrolling');
const desktopHeightCss = desktopCss.slice(desktopCss.indexOf('/* DEV 2026-11-09: balanced, height-aware desktop navigation density.'));
assert.match(desktopHeightCss, /@media \(max-height: 820px\)/, 'Compact rail must activate only for short viewports');
assert.match(desktopHeightCss, /@media \(max-height: 680px\)/, 'Shorter desktop rail needs an extra compact tier');
assert.match(desktopHeightCss, /@media \(max-height: 560px\)/, 'Very short windows need a controlled fallback tier');
assert.ok(desktopHeightCss.includes('min-height: 58px') && desktopHeightCss.includes('min-height: 54px') && desktopHeightCss.includes('gap: 4px'),
  'At 681-820px, menu must remain roomy rather than over-compressed');
assert.ok(desktopHeightCss.includes('min-height: 52px') && desktopHeightCss.includes('gap: 3px'),
  'At 561-680px, keep touch targets readable with moderate compression');
assert.ok(desktopHeightCss.includes('min-height: 44px') && desktopHeightCss.includes('gap: 2px'),
  'At extremely short heights, retain scrollable fallback');
assert.ok(!desktopHeightCss.includes('[data-hnl-nav-surface="mobile"]'), 'Mobile layout must not be modified');
console.log('HNL DESKTOP NAV HEIGHT-AWARE COMPACT GOLDEN: PASS');


// DEV 2026-11-09: Only the PC left rail active/hover highlight becomes a soft rectangle.
// Keep spacing, heights, colors, icons, tab order and the mobile navigation unchanged.
const railStart = desktopNav.indexOf('<aside data-hnl-nav-surface="desktop"');
const mobileStart = desktopNav.indexOf('data-hnl-nav-surface="mobile"');
assert.ok(railStart >= 0 && mobileStart > railStart, 'PC and mobile navigation must remain separate');
const pcRailButtons = desktopNav.slice(railStart, mobileStart);
const mobileRailButtons = desktopNav.slice(mobileStart);
assert.equal((pcRailButtons.match(/\brounded-lg\b/g) || []).length, 6,
  'All six desktop navigation buttons (main, optional and footer) use a mildly rounded rectangular highlight');
assert.doesNotMatch(pcRailButtons, /\brounded-2xl\b/, 'No pill-like selected backgrounds remain on the PC left rail');
assert.match(pcRailButtons, /bg-blue-50 text-blue-700/, 'Retain PC selected color');
assert.match(pcRailButtons, /bg-amber-100 text-amber-800/, 'Retain Super Admin selected color');
assert.match(pcRailButtons, /ring-1 ring-blue-100/, 'Retain selected outline');
assert.match(mobileRailButtons, /rounded-2xl/, 'Mobile menu styles stay unchanged');
assert.match(pcRailButtons, /min-h-\[62px\]/, 'PC main navigation height stays unchanged');
assert.match(pcRailButtons, /min-h-\[58px\]/, 'PC footer navigation height stays unchanged');
console.log('HNL PC SIDEBAR ACTIVE RECT GOLDEN: PASS');


// DEV 2026-11-09: Verify actual PC highlighted area is SQUARE (not merely less rounded).
const squareAnchor = '/* DEV 2026-11-09: exact-square desktop left-rail targets.';
assert.ok(desktopCss.includes(squareAnchor), 'PC square shape styles must be present');
const squareRule = desktopCss.slice(desktopCss.indexOf(squareAnchor));
const primarySelector = '[data-hnl-nav-surface="desktop"] [data-hnl-desktop-primary-nav="true"] > button';
const footerSelector = '[data-hnl-nav-surface="desktop"] [data-hnl-desktop-footer="true"] > button';
const parts = squareRule.split(/(?=@media \(max-height: (?:820|680|560)px\))/);
assert.equal(parts.length, 4, 'Exactly three existing responsive height breakpoints must be preserved');
const expectedSquareSizes = [
  { primary: 62, footer: 58 },
  { primary: 58, footer: 54 },
  { primary: 52, footer: 50 },
  { primary: 44, footer: 44 },
];
for (const [index, part] of parts.entries()) {
  for (const [kind, selector] of [['primary', primarySelector], ['footer', footerSelector]]) {
    const rule = part.slice(part.indexOf(selector));
    assert.ok(part.includes(selector), `Missing desktop ${kind} selector in responsive tier ${index}`);
    const width = /width:\s*(\d+)px/.exec(rule)?.[1];
    const height = /height:\s*(\d+)px/.exec(rule)?.[1];
    assert.equal(Number(width), expectedSquareSizes[index][kind], `Wrong ${kind} width in tier ${index}`);
    assert.equal(Number(height), expectedSquareSizes[index][kind], `Wrong ${kind} height in tier ${index}`);
    assert.equal(width, height, `PC ${kind} button must have a 1:1 aspect ratio in tier ${index}`);
  }
}
assert.ok(squareRule.includes('margin-inline: auto;'), 'Footer square must remain horizontally centered');
assert.ok(!squareRule.includes('data-hnl-nav-surface="mobile"'), 'Mobile must not inherit PC sizing');
console.log('HNL DESKTOP NAV TRUE SQUARE GEOMETRY GOLDEN: PASS');


// DEV 2026-11-10: A true-square PC highlight must NOT clip text inside its square.
// Labels may use the full 84px sidebar, independently of the button width (44-62px).
const pcLabelMarkup = pcRailButtons.match(/<span className="([^"]+)">\{tab\.label\}<\/span>/)?.[1] || '';
assert.ok(pcLabelMarkup, 'Desktop primary navigation must render explicit tab labels');
assert.ok(pcLabelMarkup.includes('w-[68px]') && pcLabelMarkup.includes('shrink-0') && pcLabelMarkup.includes('whitespace-nowrap') && pcLabelMarkup.includes('text-center'),
  'Desktop tab captions must remain centered and wide enough for Kho vật tư / Khối lượng in square buttons');
assert.doesNotMatch(pcLabelMarkup, /\btruncate\b|\bmax-w-full\b/, 'Desktop square nav must not truncate visible labels');
assert.match(desktopNav.slice(mobileStart), /\btruncate\b/, 'Mobile navigation layout remains unchanged');
assert.ok(!squareRule.includes('overflow: hidden') && !squareRule.includes('text-overflow: ellipsis'),
  'Square geometry CSS must not clip labels');
console.log('HNL PC SIDEBAR SQUARE LABEL VISIBILITY GOLDEN: PASS');
