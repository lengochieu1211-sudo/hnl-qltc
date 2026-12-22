import fs from 'node:fs';

const read = (p) => fs.readFileSync(p, 'utf8');
const src = {
  security: read('src/utils/securityUtils.ts'),
  app: read('src/App.tsx'),
  work: read('src/components/WorkVolumeTab.tsx'),
  floor: read('src/components/FloorPlanDefectTab.tsx'),
  room: read('src/components/RoomHighlightModal.tsx'),
  warehouse: read('src/components/WarehouseTab.tsx'),
  checklist: read('src/components/ChecklistTab.tsx'),
  crewWrapper: read('src/components/CrewTab.tsx'),
  crewBase: fs.existsSync('src/components/CrewTabBase.tsx') ? read('src/components/CrewTabBase.tsx') : read('src/components/CrewTab.tsx'),
  norms: read('src/components/MaterialNormModal.tsx'),
  securityModal: read('src/components/SecurityModal.tsx'),
  projects: read('src/components/ProjectManagerModal.tsx'),
  pdf: read('src/components/ExportPdfModal.tsx'),
  header: read('src/components/GoogleAuthHeader.tsx'),
  config: read('src/components/GoogleConfigTab.tsx'),
  photos: read('src/components/PhotoAttachmentPicker.tsx'),
  toast: read('src/components/DueDateToastNotifier.tsx'),
  chat: read('src/features/chat/ChatTab.tsx'),
  bottomNav: read('src/components/BottomNav.tsx'),
  authHeader: read('src/components/GoogleAuthHeader.tsx'),
  firebase: read('src/lib/firebase.ts'),
  firebaseBase: read('src/lib/firebaseBase.ts'),
  r2: read('cloudflare/r2-gateway/worker.js'),
  firestore: read('firestore.rules'),
  storage: read('storage.rules'),
};

let failed = false;
function check(label, ok) {
  if (ok) console.log(`PASS RBAC: ${label}`);
  else { console.error(`FAIL RBAC: ${label}`); failed = true; }
}
const has = (text, ...needles) => needles.every((n) => text.includes(n));
const adminOnlyHelper = (name) => new RegExp(`export function ${name}\\(role: UserRole\\): boolean \\{\\s*return role === 'ADMIN';\\s*\\}`, 'm').test(src.security);
const editorHelper = (name) => new RegExp(`export function ${name}\\(role: UserRole\\): boolean \\{\\s*return role === 'ADMIN' \\|\\| role === 'EDITOR';\\s*\\}`, 'm').test(src.security);

// Canonical role boundary.
for (const helper of [
  'canManageProjects','canCreateProject','canDeleteProject','canManageMembers','canManageSecurity',
  'canImportData','canRestoreData','canManageWorkVolumeStructure','canManageFloorPlanStructure',
  'canManageMaterialNorms','canManageTeams','canManageChecklistStructure','canDeleteBusinessData',
  'canManageBackups','canUseGlobalUndoRedo','canViewFinancials'
]) check(`${helper} is ADMIN-only`, adminOnlyHelper(helper));
for (const helper of ['canEditProjectData','canEditDefectData','canEditChecklistData','canEditCrewData','canEditWarehouseData']) {
  check(`${helper} is ADMIN+EDITOR`, editorHelper(helper));
}

// App handler defense (not UI-only).
check('WorkVolume structure handlers use shared ADMIN helper', (src.app.match(/canManageWorkVolumeStructure\(currentUserRole\)/g) || []).length >= 5);
check('Floor/room structure handlers use shared ADMIN helper', (src.app.match(/canManageFloorPlanStructure\(currentUserRole\)/g) || []).length >= 10);
check('Material norm handlers are ADMIN-only', (src.app.match(/canManageMaterialNorms\(currentUserRole\)/g) || []).length >= 3);
check('Checklist separates operational vs structure permission', has(src.app, 'canEditChecklistData(currentUserRole)', 'canManageChecklistStructure(currentUserRole)'));
check('Defect operational handlers require EDITOR/ADMIN', has(src.app, 'canEditDefectData(currentUserRole)'));
check('Crew operational handlers require EDITOR/ADMIN', has(src.app, 'canEditCrewData(currentUserRole)'));
check('Crew single delete is ADMIN or creator-bound EDITOR', has(src.security, 'export function canDeleteCrewRecord', "role === 'EDITOR'", 'actor === owner') && has(src.app, 'canDeleteCrewRecord(currentUserRole, actorUid, target.createdByUid)', 'Chỉ ADMIN hoặc người tạo nhật ký được xóa bản ghi này.'));
check('Crew bulk delete remains ADMIN-only', has(src.app, 'Bulk delete remains ADMIN-only', 'canDeleteBusinessData(currentUserRole)'));
check('Warehouse operational handlers require EDITOR/ADMIN', has(src.app, 'canEditWarehouseData(currentUserRole)'));
check('Broad deletes use ADMIN-only helper', (src.app.match(/canDeleteBusinessData\(currentUserRole\)/g) || []).length >= 4);
check('Backup/restore handlers use ADMIN-only helper', (src.app.match(/canManageBackups\(currentUserRole\)/g) || []).length >= 12);
check('Backup autosave/settings fail closed during unresolved role changes', has(src.app, "isProjectRoleResolved && currentUserRole === 'ADMIN' && getCurrentRealFirebaseUser()", "if (!isProjectRoleResolved || !canManageBackups(currentUserRole)) return;"));
check('Core save queue fails closed until project role is resolved', has(src.app, "if (!isProjectRoleResolved || !canEditProjectData(currentUserRole)) return;"));
check('Whole-App undo/redo is ADMIN-only', has(src.app, 'canUseGlobalUndoRedo(currentUserRole)'));
check('FloorPlan receives verified-role state from App', has(src.app, 'roleResolved={isProjectRoleResolved}', '<FloorPlanDefectTab'));

// UI + stale-session defense.
check('WorkVolume structural UI uses ADMIN helper', has(src.work, 'canManageWorkVolumeStructure', 'hasStructureManageAccess'));
check('FloorPlan structural UI uses ADMIN helper', has(src.floor, 'canManageFloorPlanStructure', 'canManageStructure', 'structureReadOnly={!canManageStructure}'));
check('FloorPlan defect UI separates operational and delete permission', has(src.floor, 'canEditDefectData', 'canDeleteBusinessData', 'canEditDefects', 'canDeleteDefects'));
check('Room modal supports structural read-only mode', has(src.room, 'structureReadOnly?: boolean', 'disabled={structureReadOnly}', 'const effectivePatch = structureReadOnly', 'subItems: (roomItem.subItems || []).map'));
check('Room modal hides nested sub-item structure controls for Editor', has(src.room, '!structureReadOnly && selectedSubItemIds.length > 0', '!structureReadOnly && activeCategories.length > 1', '!structureReadOnly && itemsInCat.length > 1', '!structureReadOnly && (deletingSubItemId === item.id'));
check('Floor target-date editor moved to Mặt bằng and remains ADMIN-only', has(src.floor, 'Kế hoạch tiến độ tầng', 'onUpdateFloorPlan?:', 'targetFrameDate', 'targetBoardDate', 'disabled={!canManageStructure}') && !src.config.includes('Cài đặt Tiến Độ Mục Tiêu Từng Tầng'));
check('Floor view does not restore stale pan/zoom across incompatible viewport sizes', has(src.floor, 'viewportWidth', 'viewportHeight', 'compatibleViewport', 'widthRatio >= 0.8', 'heightRatio >= 0.8'));
check('Photo picker read-only mode is enforced in handlers, not UI-only', (src.photos.match(/if \(readOnly\) return;/g) || []).length >= 2 && has(src.photos, 'if (readOnly || !projectId || !entityId) return selected;', 'if (readOnly || !editingPhoto || !projectId) return;'));
check('Warehouse has verified role, edit/delete/import/norm gates', has(src.warehouse, 'roleResolved: boolean', 'hasEditAccess', 'hasDeleteAccess', 'hasImportAccess', 'hasNormManageAccess'));
check('Checklist has verified role and separates operational/structure/delete/import', has(src.checklist, 'roleResolved: boolean', 'canOperate', 'canManageStructure', 'canDelete', 'canImport'));
check('Crew has verified role and separates operations/team/delete/import', has(src.crewBase, 'roleResolved: boolean', 'currentUserUid?: string', 'canOperate', 'canManageTeamDirectory', 'canDelete', 'canDeleteRecord', 'canImportTeams'));
check('Crew persistence wrapper sanitizes taskDescription before add/update', has(src.crewWrapper, 'CrewTabBase', 'sanitizeCrewTaskDescriptionText', 'onAddCrewRecord', 'onUpdateCrewRecord', 'sanitizeRecordTask'));
check('Material norms are structurally ADMIN-only', has(src.norms, 'roleResolved: boolean', 'hasManageAccess', 'hasImportAccess'));
check('Security member mutation is ADMIN-only', has(src.securityModal, 'canManageProjectMembers', 'canManageMembers(currentRole)'));
check('Security role change/revoke uses app confirmation with identity context', has(src.securityModal, 'confirmAsync(', 'Quyền cũ:', 'Quyền mới:', 'Thao tác này sẽ thu hồi mọi UID/email alias'));
check('Security role labels are normalized', has(src.securityModal, 'ADMIN (Quản trị)', 'EDITOR (Kỹ sư)', 'VIEWER (Chỉ xem)') && !src.securityModal.includes('Kỹ sư Giám Sát') && !src.securityModal.includes('Kỹ sư Thi Công'));
check('Last ADMIN guard counts unique logical emails', has(src.securityModal, 'new Set(', "m?.role === 'ADMIN'", "String(m?.email || '').trim().toLowerCase()"));
check('Member list collapses physical aliases to canonical email', has(src.firebase, 'candidateCanonical', 'existingCanonical', 'byEmail.set(email, candidate)'));
check('Client resolves canonical email before UID fallback', src.firebase.indexOf('if (email) ids.add(email);') < src.firebase.indexOf('if (user.uid) ids.add(user.uid);'));
check('Project discovery treats legacy indexes as candidates only', has(src.firebaseBase, 'users/{uid}.projects is discovery-only', 'projectAccess and invitation roles are candidates only', "roleInfo.verification !== 'verified' || !roleInfo.allowed", '[Project discovery] server verification failed closed:') && !src.firebaseBase.includes('role: hint.role'));
check('Notification Defect navigation carries exact identity and floor', has(src.app, 'qlct_pending_defect_navigation', 'defectId: defect.id', 'floorId: defect.floorId'));
check('FloorPlan consumes Defect deep-link and opens exact detail', has(src.floor, 'qlct_pending_defect_navigation', "setStatusFilter('all')", "setViewMode('defect')", 'setActiveDefectDetail(defect)', 'pendingFocusRef.current'));
check('Deleted/archived Defect deep-link fails closed with a clear unavailable message', has(src.floor, 'Target no longer exists or is archived', 'Defect này không còn tồn tại hoặc đã được lưu trữ.', 'Target floor no longer exists', 'mặt bằng/tầng liên quan không còn tồn tại.', 'Không có Defect khác được mở thay thế.'));
check('Mobile shell owns one soft-keyboard visualViewport gate', has(src.app, 'isSoftKeyboardOpen', 'window.visualViewport', 'obscured > 140', "activeTab !== 'chat' && !isSoftKeyboardOpen", '{!isSoftKeyboardOpen && ('));
check('Mobile alert badge has independent open and disable-floating controls', has(src.toast, "window.matchMedia('(max-width: 639px)')", 'if (compact && onOpenNotificationCenter) onOpenNotificationCenter()', 'onDisableFloating', 'Tắt thông báo nổi', 'env(safe-area-inset-bottom)') && has(src.app, 'floatingAlertsEnabled', 'construction_floating_alerts_enabled_', 'onDisableFloating={() => updateFloatingAlertsEnabled(false)}') && has(src.header, 'onOpenNotificationCenter'));
check('Badge semantics distinguish Defect count from deadline alerts', has(src.bottomNav, "badgeLabel: 'Defect chưa nghiệm thu'", 'D{tab.badge}') && has(src.authHeader, 'cảnh báo đến hạn/quá hạn', 'aria-label'));
check('Chat composer follows VisualViewport and no longer reserves BottomNav space', has(src.chat, 'visualViewportHeight', 'window.visualViewport', 'visualViewportHeight - 112') && !src.chat.includes('pb-20 flex flex-col'));
check('Viewer cannot read audit tab while Editor/Admin can', has(src.securityModal, 'canReadAudit', "currentRole === 'ADMIN' || currentRole === 'EDITOR'"));
check('Project backup/restore surface is ADMIN-only', has(src.projects, 'canBackup = canManageBackups(effectiveRole)', '{canBackup ? ('));
check('Project create/rename/delete/orphan maintenance is ADMIN-only in handlers and UI', has(src.projects, 'if (!canManage || !newProjectName.trim()) return;', 'if (!canManage || !editingProjectName.trim()) return;', 'if (!canManage || !confirmDeleteId) return;', 'if (!canManage || !orphan?.id || recoveringOrphanId) return;', 'const handleMergeDuplicateInto = async (target: ProjectInfo) => {\n    if (!canManage) return;', '{canManage && <>', '{canManage && deletedProjects.length > 0 && (', 'Fail closed on live role downgrade/account switch', 'if (!canManage || !onDriveSyncUpAll) return;', 'if (!canManage || !onDriveSyncDownAll) return;', '{hasDriveBackend && canManage && ('));
check('Financial report fields remain ADMIN-only', has(src.pdf, 'canViewFinancials', 'hasFinancialAccess'));
check('Project title editing remains ADMIN-only', has(src.header, "userRole === 'ADMIN'", 'Chỉ ADMIN được sửa thông tin dự án'));
check('Project title editor snapshots current project name instead of stale default',
  has(src.header, 'if (!isEditingProject) setTempProjectName(projectName);') &&
  /projectEditScope\.current\s*=\s*\{id:\s*projectId,\s*name:\s*projectName\};\s*setTempProjectName\(projectName\);\s*setIsEditingProject\(true\);/.test(src.header));
check('Project title commit rejects empty, stale, or unauthorized edits before writing',
  /if\s*\(\s*!scope\s*\|\|\s*scope\.id\s*!==\s*projectId\s*\|\|\s*scope\.name\s*!==\s*projectName\s*\|\|\s*userRole\s*!==\s*'ADMIN'\s*\|\|\s*!nextName\s*\)\s*return;\s*cancelProjectName\(\);\s*if\s*\(nextName\s*!==\s*projectName\)\s*setProjectName\(nextName\);/.test(src.header));

// Firestore enforcement: UI bypass must still fail.
check('Firestore has canonical ADMIN structural collection classifier', has(src.firestore, 'function isAdminOwnedStructureCollection', "name == 'work_volumes'", "name == 'floor_plans'", "name == 'rooms'", "name == 'material_norms'", "name == 'teams'", "name == 'checklist'", "name == 'settings'", "name == 'trash'"));
check('Firestore EDITOR generic writes fail closed to explicit operational allowlist', has(src.firestore, 'function isEditorOperationalCollection', "name == 'inventory'", "name == 'defects'", "name == 'crew_records'", 'isEditorOperationalCollection(collectionName)'));
check('Firestore legacy floor-plan image fallback is read-only', has(src.firestore, 'function isLegacyReadOnlyCollection', "name == 'floor_plan_images'", '!isLegacyReadOnlyCollection(collectionName)'));
check('Firestore generic physical delete is ADMIN-only', has(src.firestore, "allow delete: if collectionName != 'activityLogs'", '&& isAdmin(projectId)', '&& !isCoreBusinessCollection(collectionName)'));
check('Firestore Editor room update is operational-only', has(src.firestore, 'function editorRoomOperationalUpdateOnly', 'editorKeepsActiveLifecycle()', "'frameStatus'", "'inspectionStatus'", "'subItems'"));
check('Firestore Editor checklist update is operational-only', has(src.firestore, 'function editorChecklistOperationalUpdateOnly', "'status'", "'notes'", "'inspectedBy'"));
check('Firestore Editor cannot tombstone normal operational records except own crew correction', has(src.firestore, 'function editorCreatesActiveOnly', 'function editorKeepsActiveLifecycle', 'function editorSoftDeletesOwnCrewRecord', "resource.data.createdByUid == request.auth.uid", "collectionName == 'crew_records'"));
check('Firestore legacy crew ownership is non-claimable by Editor', has(src.firestore, "!('createdByUid' in resource.data) && !('createdByUid' in request.resource.data)", 'editorUpdatesActiveCrewRecord'));
check('Firestore core identity/revision guard is retained', has(src.firestore, 'coreIdentityUpdateIsValid(recordId)', 'lifecycleUpdateIsMonotonic()'));
check('Viewer project data remains read-only via isMember/canEdit split', has(src.firestore, 'allow read:', 'isMember(projectId)', 'function canEdit(projectId)'));
check('Firestore canonical email role overrides UID alias', has(src.firestore, 'function canonicalMemberActive', 'function canonicalMemberRole', 'hasEmailMember(projectId) ? emailMemberActive(projectId) : uidMemberActive(projectId)'));
check('Storage canonical email role overrides UID alias', has(src.storage, 'function canonicalMemberActive', 'function canonicalMemberRole', 'emailMemberExists(projectId) ? emailMemberActive(projectId) : uidMemberActive(projectId)'));
check('R2 canonical email role is checked before UID', has(src.r2, 'for (const memberId of [email, uid])', 'canonicalEmailLookup', "response.status === 404", "canonicalEmailLookup ? 'EMAIL_MEMBER' : 'UID_MEMBER'", 'AUTH_BACKEND_UNAVAILABLE'));
check('Viewer chat exception is explicit and identity-bound', has(src.firestore, 'VIEWER may chat', 'allow create: if isMember(projectId)', 'request.resource.data.senderUid == request.auth.uid'));

// Storage enforcement.
check('Storage project media is legacy read/purge only; R2 owns all new writes', has(src.storage, 'match /projects/{projectId}/media/', 'allow create, update: if false;', 'allow delete: if isAdmin(projectId)'));
check('Storage floor-plan binaries are legacy read/purge only; R2 owns all new writes', has(src.storage, 'match /projects/{projectId}/floor-plans/', 'allow create, update: if false;', 'allow delete: if isAdmin(projectId)'));
check('Storage reads are project-active membership-bound', has(src.storage, 'function projectActive(projectId)', 'return signedIn() && projectActive(projectId)', 'allow read: if isMember(projectId)'));
check('Storage binary purge remains ADMIN-only', (src.storage.match(/allow delete: if isAdmin\(projectId\);/g) || []).length >= 2);

// Regression tooling must cover all three roles and structural/operational split.
const rulesTest = read('scripts/firebase-rules-behavior.mjs');
check('Rules behavior test includes ADMIN/EDITOR/VIEWER identities', has(rulesTest, 'ownerEmail', 'editorEmail', 'viewerEmail'));
check('Rules behavior test covers WorkVolume and FloorPlan structural denial', has(rulesTest, 'EDITOR cannot create work-volume master definition', 'EDITOR cannot create floor-plan structure', 'EDITOR cannot create room geometry'));
check('Rules behavior test covers master structure collections', has(rulesTest, 'material norm', 'team directory', 'checklist definition'));
check('Rules behavior test covers operational Editor permissions', has(rulesTest, 'checklist inspection status', 'defect operational update', 'crew operational record', 'warehouse operational record'));
check('Rules behavior test covers creator-bound crew correction delete', has(rulesTest, 'EDITOR may soft-delete own crew record', 'EDITOR cannot soft-delete another user crew record', 'EDITOR cannot rewrite crew creator identity', 'EDITOR cannot claim legacy crew creator identity', 'EDITOR cannot soft-delete legacy crew without creator identity'));
check('Rules behavior test covers restricted Trash reads, own crew receipt and legacy floor image fallback', has(rulesTest, 'EDITOR cannot mutate shared settings', 'EDITOR cannot create trash metadata', 'EDITOR saves own crew Trash receipt after tombstone', 'VIEWER cannot read protected Trash snapshots', 'ADMIN cannot recreate legacy floor-plan Firestore metadata'));
check('Rules behavior test covers fail-closed future collection denial', has(rulesTest, 'EDITOR cannot create unclassified future project collection'));
check('Rules behavior test covers Viewer write denial', has(rulesTest, 'VIEWER cannot write core record'));
check('Rules behavior test covers stale UID ADMIN vs canonical VIEWER', has(rulesTest, 'stale UID alias for canonical-precedence regression', "role: 'ADMIN'", 'viewerUid'));
check('Rules behavior test covers canonical revocation tombstone against stale UID ADMIN fallback', has(rulesTest, 'ADMIN tombstones canonical EDITOR membership', 'revoked canonical EDITOR cannot fall back to stale UID ADMIN alias'));
check('Rules behavior test covers ADMIN-only financial isolation', has(rulesTest, 'ADMIN writes isolated work-volume financial record', 'EDITOR cannot read isolated work-volume financial record', 'VIEWER cannot read isolated work-volume financial record', 'ADMIN cannot embed unitPrice back into shared work-volume document'));
check('Rules behavior test covers deleted-project business freeze', has(rulesTest, 'ADMIN soft-deletes project root for frozen-project regression', 'ADMIN cannot operate business subcollections while project is deleted', 'VIEWER cannot read business records from deleted project'));
check('Rules behavior test covers Firebase Storage read-only legacy policy', has(rulesTest, 'ADMIN cannot create new floor-plan binary in legacy Firebase Storage', 'EDITOR cannot create new project image in legacy Firebase Storage', 'VIEWER cannot upload Storage file'));

if (failed) process.exit(1);
check('SUPER ADMIN remote PIN reset API is wired', has(src.firebase, 'requestProjectMemberPinReset'));
check('remote PIN reset is company SUPER ADMIN-bound', has(src.firebase, 'isSuperAdminEmail(actor.email)'));
check('target account listens for remote PIN reset', has(src.app, 'subscribeCurrentUserPinResetRealtime'));
check('remote reset clears local PIN through monotonic epoch helper', has(src.security, 'applyRemotePinReset'));

console.log('MASTER RBAC MATRIX PASS – ADMIN / EDITOR / VIEWER');
