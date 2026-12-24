import assert from 'node:assert/strict';
import { computeMaterialNeeds } from '../src/utils/materialNeedEngine';
import type { InventoryItem, MaterialNorm, RoomProgressItem, TeamInfo, WorkVolume } from '../src/types';

const workVolumes = [{ id: 'A', title: 'Trần chính', unit: 'm²' }] as WorkVolume[];
const teams = [{ id: 'TA', name: 'Đội A' }, { id: 'TB', name: 'Đội B' }] as TeamInfo[];
const norm = { id: 'N', materialId: 'M', materialName: 'Vật tư mẫu', category: 'Phụ kiện', unit: 'Cái', quotaQuantity: 0,
  workCategoryId: 'A', workCategoryIds: ['A'], workCategoryNormsById: { A: 1 }, normBasisUnit: 'm²', unitNormPerM2: 1 } as MaterialNorm;
const inventory = [{ id: 'IN', type: 'in', materialId: 'M', materialName: 'Vật tư mẫu', unit: 'Cái', quantity: 200 }] as InventoryItem[];
const before = JSON.stringify(inventory);
const child = (id: string, workVolume: number, volumeUnit: string, teamId = 'TA') =>
  ({ id, category: 'Trần chính', workCategoryId: 'A', teamId, workVolume, volumeUnit, name: id });
const room = (subItems: ReturnType<typeof child>[], overrides = {}) => ({
  id: 'room-1', floorId: 'floor-1', floorName: 'Tầng 1', roomName: 'Căn 1', workCategoryId: 'A',
  workCategory: 'Trần chính', workVolume: 100, volumeUnit: 'm²',
  categoryVolumes: { 'Trần chính': 100 }, subItems, ...overrides,
}) as unknown as RoomProgressItem;
const need = (rooms: RoomProgressItem[], scope = {}, norms = [norm], works = workVolumes) =>
  computeMaterialNeeds({ rooms, scope, materialNorms: norms, workVolumes: works, teams, inventory });
const mixed = room([child('S1', 100, 'm²'), child('S2', 1000, 'Cái'), child('S3', 100, 'm²', 'TB')]);
const blocked = need([mixed], { teamId: 'TA' });
assert.equal(blocked.failClosed, true);
assert.equal(blocked.lines.length, 0, '100m² + 1000 Cái must not become 1100m²');
assert.ok(blocked.warnings.some(w => w.code === 'MIXED_WORK_UNIT' && w.roomId === 'room-1' && w.teamId === 'TA' && w.workCategoryId === 'A'));
assert.equal(need([mixed], { teamId: 'TB' }).lines.length,0);
assert.equal(need([mixed], { teamId: 'TB' }).failClosed,true);
assert.ok(need([mixed], { teamId: 'TB' }).warnings.some(w=>w.code==='AMBIGUOUS_TEAM'));
assert.equal(need([mixed]).lines[0]?.estimatedQty, 100);
assert.equal(need([mixed], { teamIds: ['TA', 'TB'] }).lines[0]?.estimatedQty, 100);
assert.equal(need([mixed], { teamIds: ['TA', 'TB'] }).failClosed, false);

const compatible = room([child('S1', 20, 'm2'), child('S2', 20, 'Theo chính'), child('S3', 20, ''), child('S4', 40, 'm²', 'TB'), child('S5', 0, 'Cái')]);
assert.equal(need([compatible], { teamId: 'TA' }).failClosed,true);
assert.equal(need([compatible], { teamId: 'TA' }).lines.length,0);
assert.equal(need([compatible], { teamIds:['TA','TB'] }).lines[0]?.estimatedQty,100,'Compatible same-unit child groups do not authorize partial allocation');
const incompatible = room([child('S1', 1000, 'Cái'), child('S2', 100, 'm²', 'TB')]);
assert.equal(need([incompatible], { teamId: 'TA' }).failClosed, true, 'Explicit category factor does not authorize conversion');
assert.equal(need([incompatible], { teamId: 'TA' }).lines.length, 0);
const noOverride = { ...norm, workCategoryNormsById: undefined };
assert.equal(need([incompatible], { teamId: 'TA' }, [noOverride]).failClosed, true);
assert.equal(need([compatible], { teamId: 'TA' }, [noOverride]).lines.length,0);
assert.equal(need([compatible], { teamIds:['TA','TB'] }, [noOverride]).lines[0]?.estimatedQty,100);
const unknown = room([child('S1', 30, ''), child('S2', 70, '', 'TB')], { volumeUnit: '' });
assert.equal(need([unknown], { teamId: 'TA' }, [norm], [{ ...workVolumes[0], unit: '' }]).failClosed, true);
assert.equal(need([unknown], { teamId: 'TA' }, [norm], [{ ...workVolumes[0], unit: '' }]).lines.length, 0);
const safeRoom = room([child('S1', 20, 'm²'), child('S2',20,'Theo chính')], { id:'room-2',workVolume:20,categoryVolumes:{'Trần chính':20} });
const partial = need([mixed, safeRoom], { teamId: 'TA' });
assert.equal(partial.failClosed, true);
assert.equal(partial.lines[0]?.estimatedQty, 20, 'Only the affected room/category subset is blocked');
assert.equal(partial.lines[0]?.stockQty, 200);
assert.equal(JSON.stringify(inventory), before);
console.log('MATERIAL NEED MIXED-UNIT GOLDEN PASS');

const legacyUnknown={...unknown,floorName:'',workCategoryId:undefined,categoryVolumeUnits:{},volumeUnit:''};
assert.equal(need([legacyUnknown],{teamId:'TA'},[norm],[{...workVolumes[0],unit:''}]).failClosed,true);
assert.equal(need([legacyUnknown],{teamId:'TA'},[norm],[{...workVolumes[0],unit:''}]).lines.length,0,'legacy fallback cannot guess m² for a partial team');
const parentConflict=room([child('S1',20,'m²'),child('S2',80,'m²','TB')],{volumeUnit:'m',categoryVolumeUnits:{'Trần chính':'m'}});
assert.equal(need([parentConflict],{teamId:'TA'}).failClosed,true);
assert.equal(need([parentConflict],{teamId:'TA'}).lines.length,0,'saved parent unit disagrees with catalog; explicit norm cannot silently convert');
console.log('PASS partial-team parent unit requires non-conflicting saved/catalog evidence');
