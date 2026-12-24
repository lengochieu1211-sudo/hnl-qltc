import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeMaterialNeeds } from '../src/utils/materialNeedEngine';
import type { InventoryItem, MaterialNorm, RoomProgressItem, TeamInfo, WorkVolume } from '../src/types';

const workVolumes: WorkVolume[] = [
  { id: 'wc-ceiling', title: 'Trần thạch cao', unit: 'm²' } as WorkVolume,
];
const teams: TeamInfo[] = [
  { id: 'team-a', name: 'Đội A' } as TeamInfo,
  { id: 'team-b', name: 'Đội B' } as TeamInfo,
];
const norm: MaterialNorm = {
  id: 'norm-board',
  materialId: 'mat-board',
  materialName: 'Tấm thạch cao',
  category: 'Tấm',
  unit: 'tấm',
  quotaQuantity: 0,
  workCategoryId: 'wc-ceiling',
  workCategoryIds: ['wc-ceiling'],
  workCategoryNormsById: { 'wc-ceiling': 0.35 },
  normBasisUnit: 'm²',
  unitNormPerM2: 0.35,
} as MaterialNorm;

const multiTeamRoom: RoomProgressItem = {
  id: 'room-301',
  roomName: '301',
  floorId: 'floor-3',
  workCategoryId: 'wc-ceiling',
  workCategory: 'Trần thạch cao',
  workVolume: 100,
  volumeUnit: 'm²',
  subItems: [
    { id: 'sub-a', category: 'Trần thạch cao', workCategoryId: 'wc-ceiling', teamId: 'team-a', workVolume: 50, volumeUnit: 'm²' },
    { id: 'sub-b', category: 'Trần thạch cao', workCategoryId: 'wc-ceiling', teamId: 'team-b', workVolume: 50, volumeUnit: 'm²' },
  ],
} as RoomProgressItem;

const inventory: InventoryItem[] = [
  { id: 'in-1', type: 'in', materialId: 'mat-board', materialName: 'Tấm thạch cao', unit: 'tấm', quantity: 100 } as InventoryItem,
  { id: 'out-a', type: 'out', materialId: 'mat-board', materialName: 'Tấm thạch cao', unit: 'tấm', quantity: 10, sourceRoomId: 'room-301', sourceFloorId: 'floor-3', sourceTeamId: 'team-a' } as InventoryItem,
  { id: 'out-legacy', type: 'out', materialId: 'mat-board', materialName: 'Tấm thạch cao', unit: 'tấm', quantity: 6, sourceRoomId: 'room-301', sourceFloorId: 'floor-3' } as InventoryItem,
  // Equipment may share a display name/unit with material but must never affect Material Need.
  { id: 'equipment-lookalike', itemKind: 'equipment', type: 'out', materialName: 'Tấm thạch cao', unit: 'tấm', quantity: 50, sourceRoomId: 'room-301', sourceFloorId: 'floor-3', sourceTeamId: 'team-a' } as InventoryItem,
];

const floor = computeMaterialNeeds({ rooms: [multiTeamRoom], materialNorms: [norm], inventory, workVolumes, teams, scope: { floorId: 'floor-3' } });
assert.equal(floor.lines.length, 1);
assert.equal(floor.lines[0].estimatedQty, 35, 'Floor demand must count the room/category exactly once');
assert.equal(floor.lines[0].alreadyIssued, 16, 'Floor may subtract both allocated and legacy issues proven to belong to the floor');
assert.equal(floor.lines[0].remainingQty, 19);

const teamA = computeMaterialNeeds({ rooms: [multiTeamRoom], materialNorms: [norm], inventory, workVolumes, teams, scope: { floorId: 'floor-3', teamId: 'team-a' } });
assert.equal(teamA.lines.length,0,'Partial team cannot derive main norm from child KL');
assert.ok(teamA.warnings.some(w=>w.code==='AMBIGUOUS_TEAM'));
const teamB = computeMaterialNeeds({ rooms: [multiTeamRoom], materialNorms: [norm], inventory, workVolumes, teams, scope: { floorId: 'floor-3', teamId: 'team-b' } });
assert.equal(teamB.lines.length,0);
assert.ok(teamB.warnings.some(w=>w.code==='AMBIGUOUS_TEAM'));
// Both teams selected covers whole parent exactly once and retains issue stock.
const both = computeMaterialNeeds({rooms:[multiTeamRoom],materialNorms:[norm],inventory,workVolumes,teams,scope:{teamIds:['team-a','team-b']}});
assert.equal(both.lines[0].estimatedQty,35);
assert.equal(both.lines[0].alreadyIssued,10);
assert.equal(both.lines[0].unallocatedIssued,6);
assert.equal(both.lines[0].remainingQty,25);
assert.equal(both.lines[0].stockQty,84);
assert.ok(both.warnings.some(w=>w.code==='UNALLOCATED_ISSUE'));

const ambiguousRoom = {
  ...multiTeamRoom,
  id: 'room-302',
  roomName: '302',
  subItems: [
    { id: 'sub-a2', category: 'Trần thạch cao', workCategoryId: 'wc-ceiling', teamId: 'team-a', volumeUnit: 'm²' },
    { id: 'sub-b2', category: 'Trần thạch cao', workCategoryId: 'wc-ceiling', teamId: 'team-b', volumeUnit: 'm²' },
  ],
} as RoomProgressItem;
const ambiguous = computeMaterialNeeds({ rooms: [ambiguousRoom], materialNorms: [norm], inventory: [], workVolumes, teams, scope: { floorId: 'floor-3', teamId: 'team-a' } });
assert.equal(ambiguous.lines.length, 0, 'Ambiguous multi-team room must fail closed instead of assigning all demand to one team');
assert.equal(ambiguous.failClosed, true);
assert.ok(ambiguous.warnings.some((w) => w.code === 'AMBIGUOUS_TEAM'));

// Regression from live DEV: a room can contain different teams for different work categories.
// Sub-steps carry deterministic team ownership, while workVolume remains only at category level.
const categoryWorkVolumes: WorkVolume[] = [
  { id: 'wc-w12', title: 'Vách W12', unit: 'm²' } as WorkVolume,
  { id: 'wc-c04', title: 'Trần C04', unit: 'm²' } as WorkVolume,
  { id: 'wc-iw11', title: 'Vách IW11', unit: 'm²' } as WorkVolume,
];
const categoryNorms: MaterialNorm[] = [
  {
    id: 'norm-w12', materialId: 'mat-w12-frame', materialName: 'Thanh đứng W12', category: 'Khung vách', unit: 'Thanh', quotaQuantity: 0,
    workCategoryId: 'wc-w12', workCategoryIds: ['wc-w12'], workCategoryNormsById: { 'wc-w12': 0.85 }, normBasisUnit: 'm²', unitNormPerM2: 0.85,
  } as MaterialNorm,
  {
    id: 'norm-c04', materialId: 'mat-c04-frame', materialName: 'Xương C04', category: 'Khung trần', unit: 'Thanh', quotaQuantity: 0,
    workCategoryId: 'wc-c04', workCategoryIds: ['wc-c04'], workCategoryNormsById: { 'wc-c04': 0.4 }, normBasisUnit: 'm²', unitNormPerM2: 0.4,
  } as MaterialNorm,
  {
    id: 'norm-iw11', materialId: 'mat-iw11-frame', materialName: 'Thanh đứng IW11', category: 'Khung vách', unit: 'Thanh', quotaQuantity: 0,
    workCategoryId: 'wc-iw11', workCategoryIds: ['wc-iw11'], workCategoryNormsById: { 'wc-iw11': 0.85 }, normBasisUnit: 'm²', unitNormPerM2: 0.85,
  } as MaterialNorm,
];
const roomBhs = {
  id: 'room-bhs', roomName: 'Phòng BHS', floorId: 'floor-ground',
  categoryVolumes: { 'wc-w12': 178.27, 'wc-c04': 50 },
  categoryVolumeUnits: { 'wc-w12': 'm²', 'wc-c04': 'm²' },
  frameStatus: 'Đang làm', boardStatus: 'Đang làm', inspectionStatus: 'Chưa nghiệm thu', updatedAt: 1,
  x: 0, y: 0, width: 1, height: 1,
  subItems: [
    { id: 'w12-1', name: 'Thi công khung', category: 'Vách W12', workCategoryId: 'wc-w12', teamId: 'team-a', status: 'Đã hoàn thành' },
    { id: 'w12-2', name: 'Thi công tấm mặt 1', category: 'Vách W12', workCategoryId: 'wc-w12', teamId: 'team-a', status: 'Đã hoàn thành' },
    { id: 'w12-3', name: 'Thi công tấm mặt 2', category: 'Vách W12', workCategoryId: 'wc-w12', teamId: 'team-a', status: 'Đã hoàn thành' },
    { id: 'c04-1', name: 'Thi công khung', category: 'Trần C04', workCategoryId: 'wc-c04', teamId: 'team-b', status: 'Đang làm' },
    { id: 'c04-2', name: 'Thi công tấm', category: 'Trần C04', workCategoryId: 'wc-c04', teamId: 'team-b', status: 'Chưa làm' },
  ],
} as RoomProgressItem;

const groundTeamA = computeMaterialNeeds({
  rooms: [roomBhs], materialNorms: categoryNorms, inventory: [], workVolumes: categoryWorkVolumes, teams,
  scope: { floorId: 'floor-ground', teamId: 'team-a' },
});
assert.equal(groundTeamA.lines.length, 1, 'W12 must belong to Team A from category-level sub-step linkage');
assert.equal(groundTeamA.lines[0].materialId, 'mat-w12-frame');
assert.equal(groundTeamA.lines[0].estimatedQty, 151.53);
assert.equal(groundTeamA.warnings.some((w) => w.code === 'AMBIGUOUS_TEAM'), false);

const groundTeamB = computeMaterialNeeds({
  rooms: [roomBhs], materialNorms: categoryNorms, inventory: [], workVolumes: categoryWorkVolumes, teams,
  scope: { floorId: 'floor-ground', teamId: 'team-b' },
});
assert.equal(groundTeamB.lines.length, 1, 'C04 must belong to Team B from category-level sub-step linkage');
assert.equal(groundTeamB.lines[0].materialId, 'mat-c04-frame');
assert.equal(groundTeamB.lines[0].estimatedQty, 20);
assert.equal(groundTeamB.warnings.some((w) => w.code === 'AMBIGUOUS_TEAM'), false);

const roomIw11 = {
  id: 'room-a9-13', roomName: 'Vách NH/A9-13', floorId: 'floor-3',
  workCategoryId: 'wc-iw11', workCategory: 'Vách IW11', workVolume: 150, volumeUnit: 'm²',
  frameStatus: 'Đang làm', boardStatus: 'Đang làm', inspectionStatus: 'Chưa nghiệm thu', updatedAt: 2,
  x: 0, y: 0, width: 1, height: 1,
  subItems: [
    { id: 'iw11-1', name: 'Thi công khung', category: 'Vách IW11', workCategoryId: 'wc-iw11', teamId: 'team-a', status: 'Đã hoàn thành' },
    { id: 'iw11-2', name: 'Thi công tấm', category: 'Vách IW11', workCategoryId: 'wc-iw11', teamId: 'team-a', status: 'Đang làm' },
  ],
} as RoomProgressItem;
const floor3TeamA = computeMaterialNeeds({
  rooms: [roomIw11], materialNorms: categoryNorms, inventory: [], workVolumes: categoryWorkVolumes, teams,
  scope: { floorId: 'floor-3', teamId: 'team-a' },
});
assert.equal(floor3TeamA.lines.length, 1, 'Tầng 3 IW11 must remain visible for Team A without per-step workVolume');
assert.equal(floor3TeamA.lines[0].materialId, 'mat-iw11-frame');
assert.equal(floor3TeamA.lines[0].estimatedQty, 127.5);

// Lifecycle regression: soft-deleted norms/categories are historical only and must not participate in live Material Need.
const canonicalIdentityWork: WorkVolume = { ...workVolumes[0], id: 'wv-record-1', workCategoryId: 'wc-ceiling' } as WorkVolume;
const canonicalIdentityResult = computeMaterialNeeds({
  rooms: [{...multiTeamRoom,subItems:multiTeamRoom.subItems!.map(s=>({...s,teamId:'team-a',workCategoryId:'wv-record-1'}))}], materialNorms: [norm], inventory: [], workVolumes: [canonicalIdentityWork], teams,
  scope: { floorId: 'floor-3', teamId: 'team-a' },
});
assert.equal(canonicalIdentityResult.lines[0]?.estimatedQty, 35, 'Material engine must resolve canonical workCategoryId even when WorkVolume record id differs');

const deletedNormOnly = computeMaterialNeeds({
  rooms: [multiTeamRoom], materialNorms: [{ ...norm, deletedAt: Date.now() } as MaterialNorm], inventory: [], workVolumes, teams,
  scope: { floorId: 'floor-3' },
});
assert.equal(deletedNormOnly.lines.length, 0, 'Soft-deleted material norm must never generate live demand');
assert.ok(deletedNormOnly.warnings.some((w) => w.code === 'MISSING_NORM'), 'Active category with only a deleted norm is genuinely missing an active norm');

const deletedWorkCategory = computeMaterialNeeds({
  rooms: [multiTeamRoom], materialNorms: [norm], inventory: [], workVolumes: [{ ...workVolumes[0], deletedAt: Date.now() } as WorkVolume], teams,
  scope: { floorId: 'floor-3' },
});
assert.equal(deletedWorkCategory.lines.length, 0, 'Room reference to a deleted explicit work-category ID must not generate demand');
assert.equal(deletedWorkCategory.warnings.some((w) => w.code === 'MISSING_NORM'), false, 'Deleted/orphan category must not be misreported as a missing material norm');

// Live-data regression: very old rooms may retain only the deleted category DISPLAY NAME,
// with no workCategoryId. Such a name must not resurrect a deleted category or create MISSING_NORM.
const deletedLegacyTitle = 'Trần Thạch Cao Khung Chìm Tấm Tiêu Chuẩn';
const deletedLegacyTitleRoom = {
  ...multiTeamRoom,
  id: 'room-deleted-title-only',
  roomName: 'Legacy deleted title',
  workCategoryId: undefined,
  workCategory: '',
  workVolume: 0,
  categoryVolumes: { [deletedLegacyTitle]: 80 },
  categoryVolumeUnits: { [deletedLegacyTitle]: 'm²' },
  subItems: [],
} as RoomProgressItem;
const deletedLegacyTitleResult = computeMaterialNeeds({
  rooms: [deletedLegacyTitleRoom], materialNorms: [norm], inventory: [], workVolumes, teams, scope: { floorId: 'floor-3' },
});
assert.equal(deletedLegacyTitleResult.lines.length, 0, 'Title-only reference to a deleted category must not generate material demand');
assert.equal(deletedLegacyTitleResult.warnings.some((w) => w.code === 'MISSING_NORM'), false, 'Deleted title-only category must not be reported as a missing norm');

// Backwards compatibility: title-only legacy rows still calculate when that exact category is ACTIVE.
const activeLegacyTitleRoom = {
  ...multiTeamRoom,
  id: 'room-active-title-only',
  roomName: 'Legacy active title',
  workCategoryId: undefined,
  workCategory: '',
  workVolume: 0,
  categoryVolumes: { 'Trần thạch cao': 40 },
  categoryVolumeUnits: { 'Trần thạch cao': 'm²' },
  subItems: [],
} as RoomProgressItem;
const activeLegacyTitleResult = computeMaterialNeeds({
  rooms: [activeLegacyTitleRoom], materialNorms: [norm], inventory: [], workVolumes, teams, scope: { floorId: 'floor-3' },
});
assert.equal(activeLegacyTitleResult.lines[0]?.estimatedQty, 14, 'Title-only legacy reference must remain supported when exact category is active');
assert.equal(activeLegacyTitleResult.warnings.some((w) => w.code === 'MISSING_NORM'), false);


const floor1TeamARoom = {
  ...multiTeamRoom,
  id: 'room-101',
  roomName: '101',
  floorId: 'floor-1',
  workVolume: 40,
  subItems: [
    { id: 'sub-101-a', category: 'Trần thạch cao', workCategoryId: 'wc-ceiling', teamId: 'team-a', status: 'Đang làm' },
  ],
} as RoomProgressItem;

const teamAFloor1 = computeMaterialNeeds({ rooms: [floor1TeamARoom, multiTeamRoom], materialNorms: [norm], inventory: [], workVolumes, teams, scope: { floorIds: ['floor-1'], teamIds: ['team-a'] } });
assert.equal(teamAFloor1.lines[0]?.estimatedQty, 14, 'Team A on floor 1 must use only floor 1 demand');

const teamAFloor3 = computeMaterialNeeds({ rooms: [floor1TeamARoom, multiTeamRoom], materialNorms: [norm], inventory: [], workVolumes, teams, scope: { floorIds: ['floor-3'], teamIds: ['team-a'] } });
assert.equal(teamAFloor3.lines.length,0,'Team A partial category on floor 3 is not a proven allocation');
assert.ok(teamAFloor3.warnings.some(w=>w.code==='AMBIGUOUS_TEAM'));

const teamAFloor1And3 = computeMaterialNeeds({ rooms: [floor1TeamARoom, multiTeamRoom], materialNorms: [norm], inventory: [], workVolumes, teams, scope: { floorIds: ['floor-1', 'floor-3'], teamIds: ['team-a'] } });
assert.equal(teamAFloor1And3.lines[0]?.estimatedQty,14,'Team A across floors counts only the entirely assigned main category');
assert.ok(teamAFloor1And3.warnings.some(w=>w.code==='AMBIGUOUS_TEAM'));

const bothTeamsFloor3 = computeMaterialNeeds({ rooms: [multiTeamRoom], materialNorms: [norm], inventory: [], workVolumes, teams, scope: { floorIds: ['floor-3'], teamIds: ['team-a', 'team-b'] } });
assert.equal(bothTeamsFloor3.lines[0]?.estimatedQty, 35, 'Selecting all teams on floor 3 must equal floor demand without double-count');

const allTeamsFloors1And3 = computeMaterialNeeds({ rooms: [floor1TeamARoom, multiTeamRoom], materialNorms: [norm], inventory: [], workVolumes, teams, scope: { floorIds: ['floor-1', 'floor-3'] } });
assert.equal(allTeamsFloors1And3.lines[0]?.estimatedQty, 49, 'All teams across floors 1+3 must aggregate room demand once');


// Multi-room scope: one or many rooms must aggregate exactly the selected rooms, never the whole floor.
const roomOnly301 = computeMaterialNeeds({
  rooms: [floor1TeamARoom, multiTeamRoom], materialNorms: [norm], inventory: [], workVolumes, teams,
  scope: { roomIds: ['room-301'] },
});
assert.equal(roomOnly301.lines[0]?.estimatedQty, 35, 'Single-room scope must include only the selected room');

const rooms101And301 = computeMaterialNeeds({
  rooms: [floor1TeamARoom, multiTeamRoom], materialNorms: [norm], inventory: [], workVolumes, teams,
  scope: { roomIds: ['room-101', 'room-301'] },
});
assert.equal(rooms101And301.lines[0]?.estimatedQty, 49, 'Multi-room scope must aggregate selected rooms exactly once');

// Declared work-category scope: filter by canonical WorkVolume/workCategory IDs, not by a separate material category.
const onlyW12 = computeMaterialNeeds({
  rooms: [roomBhs], materialNorms: categoryNorms, inventory: [], workVolumes: categoryWorkVolumes, teams,
  scope: { workCategoryIds: ['wc-w12'] },
});
assert.deepEqual(onlyW12.lines.map((line) => line.materialId), ['mat-w12-frame'], 'Declared W12 work category must expose only its linked material demand');
assert.equal(onlyW12.lines[0]?.estimatedQty, 151.53);

const w12AndC04 = computeMaterialNeeds({
  rooms: [roomBhs], materialNorms: categoryNorms, inventory: [], workVolumes: categoryWorkVolumes, teams,
  scope: { workCategoryIds: ['wc-w12', 'wc-c04'] },
});
assert.deepEqual(new Set(w12AndC04.lines.map((line) => line.materialId)), new Set(['mat-w12-frame', 'mat-c04-frame']), 'Selecting multiple declared work categories must aggregate both without double-count');

const roomAndCategoryIntersection = computeMaterialNeeds({
  rooms: [roomBhs, roomIw11], materialNorms: categoryNorms, inventory: [], workVolumes: categoryWorkVolumes, teams,
  scope: { roomIds: ['room-a9-13'], workCategoryIds: ['wc-w12'] },
});
assert.equal(roomAndCategoryIntersection.lines.length, 0, 'Room + declared work-category filters must intersect instead of broadening scope');

// Issued quantities must respect declared work-category provenance. Legacy issues without enough
// category provenance remain visible as unallocated and never reduce a filtered category need.
const scopedIssueInventory: InventoryItem[] = [
  { id: 'in-w12', type: 'in', materialId: 'mat-w12-frame', materialName: 'Thanh đứng W12', unit: 'Thanh', quantity: 300 } as InventoryItem,
  { id: 'out-w12-explicit', type: 'out', materialId: 'mat-w12-frame', materialName: 'Thanh đứng W12', unit: 'Thanh', quantity: 10, sourceRoomId: 'room-bhs', sourceFloorId: 'floor-ground', sourceWorkCategoryId: 'wc-w12' } as InventoryItem,
  { id: 'out-w12-legacy', type: 'out', materialId: 'mat-w12-frame', materialName: 'Thanh đứng W12', unit: 'Thanh', quantity: 5, sourceRoomId: 'room-bhs', sourceFloorId: 'floor-ground' } as InventoryItem,
];

const allProjectIssues = computeMaterialNeeds({
  rooms: [roomBhs], materialNorms: categoryNorms, inventory: scopedIssueInventory, workVolumes: categoryWorkVolumes, teams,
});
const allProjectW12 = allProjectIssues.lines.find((line) => line.materialId === 'mat-w12-frame');
assert.equal(allProjectW12?.alreadyIssued, 15, 'Whole-project material need must subtract all project OUT transactions exactly once');
assert.equal(allProjectW12?.unallocatedIssued, 5, 'Whole-project total may subtract legacy OUT physically while still exposing ambiguous category attribution as unallocated');

const w12ScopedIssues = computeMaterialNeeds({
  rooms: [roomBhs], materialNorms: categoryNorms, inventory: scopedIssueInventory, workVolumes: categoryWorkVolumes, teams,
  scope: { roomIds: ['room-bhs'], workCategoryIds: ['wc-w12'] },
});
assert.equal(w12ScopedIssues.lines[0]?.alreadyIssued, 10, 'Filtered work category may subtract only explicitly/provably linked OUT transactions');
assert.equal(w12ScopedIssues.lines[0]?.unallocatedIssued, 5, 'Legacy issue with ambiguous category provenance must remain unallocated');
assert.ok(w12ScopedIssues.warnings.some((warning) => warning.code === 'UNALLOCATED_ISSUE'), 'Ambiguous category issue must surface a fail-closed warning');

const missingNorm = computeMaterialNeeds({ rooms: [multiTeamRoom], materialNorms: [], inventory: [], workVolumes, teams, scope: { floorId: 'floor-3' } });
assert.equal(missingNorm.lines.length, 0);
assert.equal(missingNorm.failClosed, true);
assert.ok(missingNorm.warnings.some((w) => w.code === 'MISSING_NORM'));

const mismatchedNorm = { ...norm, id: 'norm-bad-unit', workCategoryNormsById: undefined, unitNormPerM2: 0.35, normBasisUnit: 'm' } as MaterialNorm;
const unitMismatch = computeMaterialNeeds({ rooms: [multiTeamRoom], materialNorms: [mismatchedNorm], inventory: [], workVolumes, teams, scope: { floorId: 'floor-3' } });
assert.equal(unitMismatch.lines.length, 0);
assert.equal(unitMismatch.failClosed, true);
assert.ok(unitMismatch.warnings.some((w) => w.code === 'UNIT_MISMATCH'));

// Regression: legacy room retains floorId but no floorName while WorkVolume is scoped only by floor display name.
const legacyFloorNameOnlyWork: WorkVolume = { id: 'wc-legacy-floor-name', title: 'Vách IW11 Legacy', unit: 'm²', floor: 'Tầng 1' } as WorkVolume;
const legacyFloorNameOnlyNorm: MaterialNorm = {
  ...norm,
  id: 'norm-legacy-floor-name',
  materialId: 'mat-legacy-floor-name',
  materialName: 'Khung IW11 Legacy',
  workCategoryId: 'wc-legacy-floor-name',
  workCategoryIds: ['wc-legacy-floor-name'],
  workCategoryNormsById: { 'wc-legacy-floor-name': 0.5 },
  unitNormPerM2: 0.5,
} as MaterialNorm;
const legacyMissingFloorNameRoom = {
  ...multiTeamRoom,
  id: 'room-legacy-missing-floor-name',
  roomName: 'Legacy thiếu floorName',
  floorId: 'floor-legacy-1',
  floorName: undefined,
  workCategoryId: undefined,
  workCategory: '',
  workVolume: 0,
  categoryVolumes: { 'Vách IW11 Legacy': 20 },
  categoryVolumeUnits: { 'Vách IW11 Legacy': 'm²' },
  subItems: [],
} as RoomProgressItem;
const legacyMissingFloorNameResult = computeMaterialNeeds({
  rooms: [legacyMissingFloorNameRoom],
  materialNorms: [legacyFloorNameOnlyNorm],
  inventory: [],
  workVolumes: [legacyFloorNameOnlyWork],
  teams,
  scope: { floorId: 'floor-legacy-1' },
});
assert.equal(legacyMissingFloorNameResult.lines.length, 1, 'Unique active category title must restore material demand when only legacy floorName is missing');
assert.equal(legacyMissingFloorNameResult.lines[0]?.estimatedQty, 10);

const duplicateLegacyTitleWork: WorkVolume[] = [
  legacyFloorNameOnlyWork,
  { id: 'wc-legacy-floor-name-2', title: 'Vách IW11 Legacy', unit: 'm²', floor: 'Tầng 2' } as WorkVolume,
];
const duplicateLegacyTitleResult = computeMaterialNeeds({
  rooms: [legacyMissingFloorNameRoom],
  materialNorms: [legacyFloorNameOnlyNorm],
  inventory: [],
  workVolumes: duplicateLegacyTitleWork,
  teams,
  scope: { floorId: 'floor-legacy-1' },
});
assert.equal(duplicateLegacyTitleResult.lines.length, 0, 'Duplicate same-title categories must remain fail-closed when floorName is missing');
assert.ok(duplicateLegacyTitleResult.warnings.some((warning) => warning.code === 'AMBIGUOUS_LINK'));

// UI semantics regression: total planned norm and scoped material need are intentionally different concepts.
const scopedPlanWork = {
  id: 'wc-plan-vs-scope',
  workCategoryId: 'wc-plan-vs-scope',
  title: 'Trần scope test',
  unit: 'm²',
  planned: 100,
} as WorkVolume;
const scopedPlanNorm = {
  ...norm,
  id: 'norm-plan-vs-scope',
  materialId: 'mat-plan-vs-scope',
  materialName: 'Tấm scope test',
  workCategoryId: 'wc-plan-vs-scope',
  workCategoryIds: ['wc-plan-vs-scope'],
  workCategoryNormsById: { 'wc-plan-vs-scope': 0.35 },
  unitNormPerM2: 0.35,
  normBasisUnit: 'm²',
} as MaterialNorm;
const scopedPlanRoom = {
  ...multiTeamRoom,
  id: 'room-plan-vs-scope',
  roomName: 'Scope 40m2',
  workCategoryId: 'wc-plan-vs-scope',
  workCategory: 'Trần scope test',
  workVolume: 40,
  subItems: [],
} as RoomProgressItem;
const scopedPlanResult = computeMaterialNeeds({
  rooms: [scopedPlanRoom],
  materialNorms: [scopedPlanNorm],
  inventory: [],
  workVolumes: [scopedPlanWork],
  teams,
  scope: { floorId: 'floor-3' },
});
const totalPlannedNorm = Number(scopedPlanWork.planned || 0) * 0.35;
assert.equal(totalPlannedNorm, 35, 'Total planned norm must be based on WorkVolume.planned');
assert.equal(scopedPlanResult.lines[0]?.estimatedQty, 14, 'Scoped material need must be based on the 40m² room allocation');
assert.notEqual(totalPlannedNorm, scopedPlanResult.lines[0]?.estimatedQty, 'Planned norm and scoped need must never be conflated');

const warehouseSource = readFileSync(new URL('../src/components/WarehouseTab.tsx', import.meta.url), 'utf8');
const materialNormSource = readFileSync(new URL('../src/components/MaterialNormModal.tsx', import.meta.url), 'utf8');
const appSource = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
assert.match(warehouseSource, /Nhu cầu vật tư theo định mức/, 'Warehouse UI must label project-plan quota explicitly');
assert.match(warehouseSource, /Nhu cầu theo phạm vi/, 'Warehouse UI must label scoped Material Need explicitly');
assert.match(materialNormSource, /Nhu cầu vật tư theo định mức/, 'Material Norm UI must label planned quota explicitly');
assert.match(appSource, /Number\(work\.planned\) \|\| 0\) \* factor/, 'Central planned quota must remain WorkVolume.planned × norm factor');

// Regression: orphaned authoritative IDs must never use the generic compatible-unit factor.
const missingCategoryNorm = { ...norm, id: 'N-MISSING-REF', workCategoryId: 'WC-MISSING', workCategoryIds: ['WC-MISSING'],
  workCategoryNormsById: undefined, unitNormPerM2: 2 } as MaterialNorm;
const missingCategoryNeed = computeMaterialNeeds({ rooms: [multiTeamRoom], materialNorms: [missingCategoryNorm],
  inventory: [], workVolumes, teams, scope: { floorId: 'floor-3' } });
assert.equal(missingCategoryNeed.lines.length, 0, 'Orphaned norm must not generate the misleading 200-unit estimate');
assert.equal(missingCategoryNeed.failClosed, true);
assert.ok(missingCategoryNeed.warnings.some((w) => w.message.includes('không hợp lệ')));
const mixedReferenceNeed = computeMaterialNeeds({ rooms: [multiTeamRoom], materialNorms: [{ ...norm, workCategoryIds: ['wc-ceiling', 'WC-MISSING'] }],
  inventory: [], workVolumes, teams, scope: { floorId: 'floor-3' } });
assert.equal(mixedReferenceNeed.lines.length, 0, 'Any unresolved reference blocks the affected norm, even when one ID resolves');
assert.equal(mixedReferenceNeed.failClosed, true);
const stillValidNeed = computeMaterialNeeds({ rooms: [multiTeamRoom], materialNorms: [norm], inventory: [], workVolumes, teams, scope: { floorId: 'floor-3' } });
assert.equal(stillValidNeed.lines[0]?.estimatedQty, 35, 'A valid norm must remain calculable');
console.log('PASS material need: orphan norm fail-closed and valid norm unchanged');

console.log('MATERIAL NEED GOLDEN PASS');

// A partial per-category override map must not suppress the compatible default.
const resetScopeNorm = { ...norm, workCategoryId: 'wc-w12', workCategoryIds: ['wc-w12', 'wc-c04'], workCategoryNormsById: { 'wc-w12': 0 }, unitNormPerM2: 0.35 } as MaterialNorm;
const resetScope = computeMaterialNeeds({ rooms: [roomBhs], materialNorms: [resetScopeNorm], inventory: [], workVolumes: categoryWorkVolumes, teams });
assert.equal(resetScope.lines[0]?.estimatedQty, 17.5, 'Explicit zero remains zero; missing override uses default for C04');
assert.equal(resetScope.warnings.some(w => w.code === 'UNIT_MISMATCH'), false, 'Explicit zero is not a unit mismatch');
const resetAll = computeMaterialNeeds({ rooms: [roomBhs], materialNorms: [{ ...resetScopeNorm, workCategoryNormsById: {} }], inventory: [], workVolumes: categoryWorkVolumes, teams });
assert.equal(resetAll.lines[0]?.estimatedQty, 79.89, 'Cleared override map restores the general norm for both categories');
console.log('Material norm reset/zero regression: PASS');
