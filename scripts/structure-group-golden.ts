import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFloorDuplicateNames, moveFloorsToStructureGroup, normalizeStructureGroupConfig, resolveFloorStructureGroupId } from '../src/utils/structureGroupUtils';
import { planEmptyStructureGroupDelete, planRestoreStructureGroup } from '../src/utils/structureGroupTrashPolicy';
import { planQuickGroupRename,validateQuickFloorEdits } from '../src/utils/quickGridStructureEdits';

const config = normalizeStructureGroupConfig({
  enabled: true,
  label: 'Khu / Khối',
  groups: [
    { id: 'tower-1', name: 'Tháp 1', order: 0 },
    { id: 'tower-2', name: 'Tháp 2', order: 1 },
  ],
  defaultGroupId: 'tower-1',
});

const groupDelete = planEmptyStructureGroupDelete(config, 'tower-2', [{ structureGroupId: 'tower-1' }] as any);
assert.equal(groupDelete.next.groups.length, 1);
assert.equal(groupDelete.deleted.id, 'tower-2');
const groupRecovered = planRestoreStructureGroup(groupDelete.next, groupDelete.deleted);
assert.deepEqual(groupRecovered.groups.map((g) => g.id), ['tower-1', 'tower-2']);
assert.throws(() => planRestoreStructureGroup(groupRecovered, groupDelete.deleted), /STRUCTURE_TRASH_GROUP_ID_ALREADY_EXISTS/);
assert.throws(() => planEmptyStructureGroupDelete(config, 'tower-2', [{ structureGroupId: 'tower-2' }] as any),
  /STRUCTURE_TRASH_GROUP_HAS_FLOOR_REFERENCES/, 'tombstoned floors must also block group deletion');
assert.throws(() => planEmptyStructureGroupDelete(config, 'tower-1', [{}] as any),
  /STRUCTURE_TRASH_GROUP_HAS_FLOOR_REFERENCES/, 'legacy floors may use the default group');
assert.throws(() => planEmptyStructureGroupDelete(groupDelete.next, 'tower-1', []),
  /STRUCTURE_TRASH_LAST_GROUP/, 'project must retain one group');
assert.equal(resolveFloorStructureGroupId({ structureGroupId: 'tower-2' } as any, config), 'tower-2');
assert.equal(resolveFloorStructureGroupId({} as any, config), 'tower-1', 'legacy floor must remain readable via default group');
assert.equal(normalizeStructureGroupConfig({ ...config, groups: [{ id: 'tower-1', name: 'Tháp 1' }], defaultGroupId: 'tower-2' }).defaultGroupId, 'tower-1');
assert.equal(normalizeStructureGroupConfig({ ...config, groups: [{ id: 'tower-1', name: 'Tháp 1' }, { id: 'tower-1', name: 'Duplicate' }] }).groups.length, 1);

const bulkSource = [
  { id: 'f-a', floorName: 'Tầng A', structureGroupId: 'tower-1', order: 0, imageUrl: 'a', uploadedAt: '2026-09-25' },
  { id: 'f-b', floorName: 'Tầng B', structureGroupId: 'tower-2', order: 1, imageUrl: 'b', uploadedAt: '2026-09-25' },
  { id: 'f-c', floorName: 'Tầng C', structureGroupId: 'tower-1', order: 2, imageUrl: 'c', uploadedAt: '2026-09-25' },
] as any[];
const bulkMoved = moveFloorsToStructureGroup(bulkSource, ['f-c', 'f-a'], 'tower-2', config);
assert.equal(bulkMoved.find((floor) => floor.id === 'f-a')?.structureGroupId, 'tower-2');
assert.equal(bulkMoved.find((floor) => floor.id === 'f-c')?.structureGroupId, 'tower-2');
assert.equal(bulkMoved[1], bulkSource[1], 'unselected floor object must remain untouched');
assert.ok(Number(bulkMoved.find((floor) => floor.id === 'f-a')?.order) < Number(bulkMoved.find((floor) => floor.id === 'f-c')?.order), 'selected floors must preserve prior relative order');
assert.ok(Number(bulkMoved.find((floor) => floor.id === 'f-a')?.order) > Number(bulkMoved.find((floor) => floor.id === 'f-b')?.order), 'moved floors must append after existing destination floors');

assert.deepEqual(
  buildFloorDuplicateNames('Tầng 5', 3, ['Tầng 5', 'Tầng 5 (Bản sao)']),
  ['Tầng 5 (Bản sao 2)', 'Tầng 5 (Bản sao 3)', 'Tầng 5 (Bản sao 4)'],
  'bulk duplicate names must stay unique and deterministic',
);
assert.equal(buildFloorDuplicateNames('Tầng 2', 99).length, 20, 'duplicate copies must be safety-capped at 20 per source floor');

const exportSource = readFileSync(new URL('../src/components/ExportPdfModal.tsx', import.meta.url), 'utf8');
assert.ok(exportSource.includes('const roomScopeOptions = baseRoomScopeOptions.slice().sort'), 'report room options must cascade from floor scope, not selected team');
assert.equal(exportSource.includes('baseRoomScopeOptions.filter(roomMatchesTeamScope).slice().sort'), false, 'team filter must not cyclically remove room options');
assert.ok(exportSource.includes('const groupScopedFloorIdsKey = groupScopedFloorPlans.map((floor) => floor.id).sort().join'), 'report cascade must track actual floor IDs after a floor moves Khu/Khối');

const warehouseSource = readFileSync(new URL('../src/components/WarehouseTab.tsx', import.meta.url), 'utf8');
assert.ok(warehouseSource.includes('linkedRoom?.floorId || item.sourceFloorId ||'), 'warehouse edit must resolve Room -> Floor before Khu/Khối');
assert.ok(warehouseSource.includes('const finalIssueStructureGroupId = finalIssueFloor && normalizedStructureConfig.enabled'), 'warehouse submit must derive Khu/Khối from the authoritative floor');
assert.ok(warehouseSource.includes('materialNeedGroupFloorIdSet && materialNeedGroupFloorIdSet.size === 0'), 'empty Khu/Khối material scope must not fail open to all floors');

assert.ok(warehouseSource.includes('absolute left-0 right-0 z-40 mt-1 max-h-52'), 'material-need pickers must open as compact floating dropdowns');
assert.ok(warehouseSource.includes('setShowMaterialFloorPicker(false); setShowMaterialRoomPicker(false);'), 'material-need picker must close sibling dropdowns');

assert.ok(exportSource.includes('showReportStructureGroupPicker'), 'report scope must use compact dropdown picker state');
assert.ok(exportSource.includes('reportFloorSummary'), 'report scope must render compact summaries instead of always-open checkbox columns');
assert.ok(exportSource.includes('absolute left-0 right-0 z-40 mt-1 max-h-52'), 'report scope pickers must open as floating dropdowns');

const floorPlanSource = readFileSync(new URL('../src/components/FloorPlanDefectTab.tsx', import.meta.url), 'utf8');
assert.ok(floorPlanSource.includes("const [editingStructureGroupId"), 'Khu/Khối rename must use explicit edit state');
assert.ok(floorPlanSource.includes("title=\"Lưu tên Khu/Khối\""), 'Khu/Khối rename must require an explicit save action');
assert.equal(floorPlanSource.includes("defaultValue={group.name}"), false, 'Khu/Khối must not auto-save rename through blur/defaultValue');
assert.ok(floorPlanSource.includes('applyGroupQuickSort'), 'Khu/Khối quick sort must persist group order');
assert.ok(floorPlanSource.includes('applyFloorQuickSortWithinGroups'), 'floor quick sort must persist order inside each Khu/Khối');
assert.ok(floorPlanSource.includes("moveFloorWithinGroup"), 'manual floor reorder must stay inside its Khu/Khối');
assert.ok(floorPlanSource.includes("visibleFloorPlans.map((fp)"), 'project floor list must honor Khu/Khối filter');
assert.ok(floorPlanSource.includes("getFloorStructureGroupName(activeFloor, normalizedStructureConfig)"), 'active floor breadcrumb must show its Khu/Khối');
assert.ok(floorPlanSource.includes("getFloorStructureGroupName(fp, normalizedStructureConfig)} → ${fp.floorName}"), 'floor chips must disambiguate duplicate floor names by Khu/Khối');

assert.ok(floorPlanSource.includes("visibleFloorPlans.find((fp) => fp.id === selectedFloorId)"), 'active floor must stay inside selected Khu/Khối filter');
assert.ok(floorPlanSource.includes("Never carry hidden bulk-delete targets across Khu/Khối filters"), 'Khu/Khối filter must clear hidden bulk-delete targets');
assert.ok(floorPlanSource.includes("visibleFloorPlans.map((floor, index) =>"), 'floor progress list must honor the Khu/Khối filter');
assert.ok(floorPlanSource.includes("changeFloorStructureGroupStable"), 'moving a floor to another Khu/Khối must preserve a stable persisted order');
assert.ok(floorPlanSource.includes("changeFloorStructureGroupStable(fp.id, event.target.value)"), 'management Khu/Khối reassignment must use stable move helper');
assert.ok(floorPlanSource.includes('moveSelectedFloorsToStructureGroupStable'), 'floor manager must support bulk Khu/Khối move without rewriting linked business IDs');
assert.ok(floorPlanSource.includes('Thao tác tầng đã chọn'), 'floor manager must expose one unified checkbox-driven action bar');
assert.equal(floorPlanSource.includes('Chuyển nhiều tầng giữa Khu/Khối'), false, 'separate legacy bulk-move panel must be removed');
assert.ok(floorPlanSource.includes('Số bản / tầng'), 'bulk floor duplicate must let the user choose how many copies per selected floor');
assert.ok(floorPlanSource.includes('duplicateManagedFloors'), 'bulk duplicate must use the guarded selected-floor flow');
assert.ok(floorPlanSource.includes('deleteManagedFloors'), 'bulk delete must use the guarded selected-floor flow');
assert.ok(floorPlanSource.includes('Không thể xóa toàn bộ mặt bằng. Dự án cần duy trì ít nhất 1 tầng.'), 'bulk delete must fail closed when every floor is selected');
assert.ok(floorPlanSource.includes('onBulkMoveFloorPlansToStructureGroup(selectedInSavedOrder.map((floor) => floor.id), nextGroupId)'), 'bulk Khu/Khối move must use the dedicated minimal App handler when available');
assert.ok(floorPlanSource.includes('Chọn tất cả ${currentGroupFloors.length} tầng trong'), 'bulk Khu/Khối move must support selecting every floor inside one group');
assert.ok(floorPlanSource.includes('<span>Chọn tất cả</span>'), 'multi-select Khu/Khối UI must visibly label select-all per group');
assert.ok(floorPlanSource.includes('grid-cols-[minmax(0,1fr)_auto]') && floorPlanSource.includes('justify-self-end self-start') && floorPlanSource.includes('Sửa tên / Nhân bản / Xóa'), 'floor overflow menu must stay pinned to the far right independently from long floor names');
assert.ok(floorPlanSource.includes("confirmLabel: 'Tắt và giữ nguyên dữ liệu'"), 'disabling Khu/Khối must require an explicit data-preserving confirmation');
assert.ok(floorPlanSource.includes('Tắt Khu/Khối chỉ ẩn phân nhóm, không gộp/xóa dữ liệu'), 'disable warning must state that grouping data is preserved');
assert.ok(floorPlanSource.includes('Tầng chưa gán nhóm hiển thị tại') && !floorPlanSource.includes('Khu/Khối mặc định cho tầng chưa phân nhóm') && !floorPlanSource.includes('legacy chưa có <code>structureGroupId</code>'), 'legacy floor display-group control must stay simple, non-technical, and only appear with grouping UI');
assert.equal(floorPlanSource.includes('>\n                          Xem\n'), false, 'floor manager must not keep a separate Xem button');
assert.ok(floorPlanSource.includes('setSelectedFloorId(fp.id);\n                        setShowManageFloorsModal(false);'), 'clicking the floor row must open/select that floor directly');

const appSource = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const rulesSource = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const firebaseBaseSource = readFileSync(new URL('../src/lib/firebaseBase.ts', import.meta.url), 'utf8');
assert.ok(appSource.includes("saveProjectSharedSettings(activeProjectIdRef.current, { structure: next })"), 'Khu/Khối config must sync through shared project settings');
const groupTrashSource = readFileSync(new URL('../src/lib/structureGroupTrash.ts', import.meta.url), 'utf8');
const groupRestoreSource = readFileSync(new URL('../src/lib/trashRestore.ts', import.meta.url), 'utf8');
const purgeSource = readFileSync(new URL('../src/lib/cloudBinaryPurge.ts', import.meta.url), 'utf8');
assert.ok(groupTrashSource.indexOf('const floorIndex = await getDocsFromServer') > groupTrashSource.indexOf('structureGroupDeleteLocks: locks'), 'floor index must be queried after lock is persisted');
assert.ok(groupTrashSource.includes('STRUCTURE_TRASH_GROUP_LOCK_LOST') && groupTrashSource.includes('structureGroupDeletedIds: Array.from(new Set'), 'delete must retain lock ownership and durable group denylist');
assert.ok(groupRestoreSource.includes('structureGroupDeletedIds: deletedIds.filter((id) => id !== item.entityId)'), 'atomic restore must release deleted-ID guard');
assert.equal(rulesSource.split("collectionName != 'floor_plans' || floorGroupIsNotDeleting(projectId)").length - 1, 2, 'Rules must block floor create and update during deletion');
assert.ok(groupTrashSource.includes('runTransaction(db, async (tx)') && groupTrashSource.includes('tx.set(receiptRef, operation)')
  && groupTrashSource.includes('tx.update(settingsRef'), 'group delete and Trash receipt must commit atomically');
assert.ok(groupTrashSource.includes('STRUCTURE_TRASH_MUST_ENABLE_TRASH'), 'Trash OFF must fail closed for group deletion');
assert.ok(groupRestoreSource.includes("operation.deletedItems[0]?.collection === 'structureGroups'")
  && groupRestoreSource.includes('transaction.delete(operationRef)'), 'group restore must commit settings and receipt removal together');
assert.ok(purgeSource.includes('TRASH_PURGE_STRUCTURE_GROUP_HAS_FLOOR_REFERENCES'),
  'purge must reject group receipts while any server floor still references the group');
assert.ok(floorPlanSource.includes('onDeleteStructureGroup?.(group.id)'),
  'group delete UI must use atomic handler, never generic settings update');
assert.ok(appSource.includes('activeProjectIdRef.current !== targetProjectId'),
  'in-flight group deletion must not replace another project structure after a project switch');
assert.ok(appSource.includes('subscribeProjectSharedSettings(activeProjectId, (settings) =>'), 'Khu/Khối config must update in realtime across authenticated accounts');
assert.ok(appSource.includes('const handleBulkMoveFloorPlansToStructureGroup = (ids: string[], targetGroupId: string) =>') && appSource.includes('floorPlans: moveFloorsToStructureGroup(prev.floorPlans, ids, targetGroupId, normalizedStructure)'), 'bulk move must use the minimal pure helper and not rewrite linked business collections');
assert.ok(rulesSource.includes('isSuperAdmin() || isOwner(projectId) || canonicalMemberActive(projectId)'), 'SuperAdmin and project members must retain project read access for Khu/Khối data');
assert.ok(firebaseBaseSource.includes("if (isSuperAdminEmail(user.email))") && firebaseBaseSource.includes("return { allowed: true, role: 'ADMIN'"), 'SuperAdmin must resolve as ADMIN for every existing project without per-project membership');
assert.ok(firebaseBaseSource.includes("getDocsFromServer(collection(db, 'projects'))") && firebaseBaseSource.includes("const allProjectsQuery = collection(db, 'projects')"), 'SuperAdmin project discovery must include all project roots in initial and realtime reads');

assert.ok(floorPlanSource.includes("const [editingStructureLabel"), 'structure level label must use explicit edit state');
assert.ok(
  floorPlanSource.includes('title="Lưu tên cấp"')
    && floorPlanSource.includes('editingStructureLabelValue.trim()')
    && floorPlanSource.includes("setEditingStructureLabel(false);"),
  'structure level label must require explicit save'
);
assert.equal(floorPlanSource.includes('value={normalizedStructureConfig.label}\n                    onChange={(e) => onStructureConfigChange'), false, 'structure level label must not save on every keystroke');
assert.ok(floorPlanSource.includes('normalizedStructureConfig.groups.length >= 6'), 'Khu/Khối quick sort must follow the 6-item rule');
assert.equal(floorPlanSource.includes('minItems={0}'), false, 'Khu/Khối/Tầng quick sort must not bypass the global 6-item threshold');

assert.ok(exportSource.includes("if (current.includes('all')) return [value];"), 'report multi-select must allow switching from Tất cả to one item');
assert.equal(exportSource.includes('disabled={allStructureGroupsSelected}'), false, 'report Khu/Khối options must stay selectable while Tất cả is active');
assert.equal(exportSource.includes('disabled={isAllSelected}'), false, 'report floor options must stay selectable while Tất cả is active');
assert.equal(exportSource.includes('disabled={allRoomsSelected}'), false, 'report room options must stay selectable while Tất cả is active');
assert.equal(exportSource.includes('disabled={allTeamsSelected}'), false, 'report team options must stay selectable while Tất cả is active');

console.log('structure-group-golden: PASS');


// Backup contract regression: hierarchy/project metadata must survive JSON DR backup.
// Security state (RBAC/members/PIN/secrets) is deliberately outside this contract.
assert.ok(appSource.includes('schemaVersion: 4'), 'single-project backup schema must be v4 after shared-settings coverage');
assert.ok(appSource.includes('projectLocation,') && appSource.includes('...(sharedSettings ? { sharedSettings } : {})'), 'backup must include project location and shared settings');
assert.ok(appSource.includes('fetchProjectSharedSettingsSnapshot(activeProjectId, true)'), 'single-project backup must read authoritative Cloud shared settings');
const serializerSource=readFileSync(new URL('../src/utils/projectBackupSerialization.ts',import.meta.url),'utf8');
assert.ok(appSource.includes('fetchProjectSharedSettingsSnapshot(projectId, true)') && appSource.includes('appendProjectBackupDump(allData,projectId,payload,backupFloorPlans,projectSharedSettings') && serializerSource.includes("put('construction_shared_settings',JSON.stringify(settings))"), 'all-project backup must pass verified shared settings into the canonical scoped writer');
assert.ok(appSource.includes('await saveProjectSharedSettings(pid, settingsToRestore)'), 'restore must persist the resolved project shared settings');
assert.ok(appSource.includes("options?.sharedSettingsRestoreMode === 'merge-newer'"), 'SMART MERGE must guard shared settings by Cloud timestamp');
assert.ok(appSource.includes('incomingSettingsTime <= currentSettingsTime'), 'stale backup shared settings must not roll back newer Cloud settings');
assert.ok(appSource.includes('setStructureConfig(normalizeStructureGroupConfig(settingsToRestore.structure))'), 'restore must hydrate Khu/Khối immediately from the resolved settings');
const normalizerSource = readFileSync(new URL('../src/utils/dataNormalizer.ts', import.meta.url), 'utf8');
assert.ok(normalizerSource.includes('obj.project.projectLocation') && normalizerSource.includes("extractObject(['sharedSettings', 'construction_shared_settings'])"), 'import normalizer must preserve project location and v4/shared-dump settings');
const typeSource = readFileSync(new URL('../src/types.ts', import.meta.url), 'utf8');
assert.ok(typeSource.includes('schemaVersion: 3 | 4') && typeSource.includes('sharedSettings?:'), 'backup type must remain backward-compatible with v3 while defining v4 settings');
assert.equal(typeSource.includes('members?:') || typeSource.includes('pin?:') || typeSource.includes('secrets?:'), false, 'backup contract must not add security membership/PIN/secrets');

const rename=planQuickGroupRename(config,{groupId:'tower-1',name:'Khối A',expected:config});
assert.deepEqual(rename.groups.map(g=>g.id),config.groups.map(g=>g.id));assert.equal(rename.groups[0].name,'Khối A');assert.deepEqual(rename.groups[1],config.groups[1]);assert.equal(config.groups[0].name,'Tháp 1');
assert.throws(()=>planQuickGroupRename(rename,{groupId:'tower-1',name:'Khối X',expected:config}),/đã thay đổi/);
assert.throws(()=>planQuickGroupRename(config,{groupId:'tower-1',name:' tháp 2 ',expected:config}),/đã tồn tại/);
const dupFloors=bulkSource.map(f=>({...f}));dupFloors[1].floorName='Tầng 1';
validateQuickFloorEdits(dupFloors,config,new Map([['f-a',{floorName:'Tầng 1',structureGroupId:'tower-1'}]]));
assert.throws(()=>validateQuickFloorEdits(dupFloors,config,new Map([['f-a',{floorName:'Tầng 1',structureGroupId:'tower-2'}]])),/đã tồn tại/);
validateQuickFloorEdits([...dupFloors,{...dupFloors[1],id:'deleted-f',structureGroupId:'tower-1',deletedAt:1}],config,new Map([['f-a',{floorName:'Tầng 1',structureGroupId:'tower-1'}]]));
assert.throws(()=>validateQuickFloorEdits(dupFloors,config,new Map([['f-a',{floorName:'Tên chung',structureGroupId:'tower-1'}],['f-c',{floorName:'Tên chung',structureGroupId:'tower-1'}]])),/Nhiều tầng/);
console.log('QUICK GRID STRUCTURE NAMES AND DESTINATION NAMESPACE PASS');
