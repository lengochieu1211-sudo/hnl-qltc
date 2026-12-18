import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildWorkVolumeSelectedTeamMatcher, computeWorkVolumeDetailBreakdown } from '../src/utils/workVolumeComputation';
import type { RoomProgressItem, WorkVolume } from '../src/types';

const work = { id: 'WV', title: 'Vách', unit: 'm²', planned: 120 } as WorkVolume;
const makeRoom = (crew: Array<[string | undefined, string]>): RoomProgressItem => ({
  id: 'ROOM', roomName: 'Phòng thử', floorId: 'F', floorName: 'Tầng thử',
  workCategoryId: 'WV', workCategory: 'Vách', categoryVolumes: { WV: 120 },
  categoryVolumeUnits: { WV: 'm²' }, assignedTeam: 'B', teamId: 'b',
  subItems: crew.map(([teamId, assignedTeam], i) => ({
    id: 'S' + i, name: 'Công đoạn ' + i, workCategoryId: 'WV', teamId,
    assignedTeam, status: 'Đã hoàn thành', workVolume: 40, volumeUnit: 'm²',
  })),
} as RoomProgressItem);
const qty = (room: RoomProgressItem, names: string[]) => {
  const rooms = [room];
  return computeWorkVolumeDetailBreakdown(work, [work], rooms, [], buildWorkVolumeSelectedTeamMatcher(rooms, names));
};
const clean = makeRoom([['a', 'A'], ['b', 'B'], ['c', 'C']]);
assert.equal(qty(clean, []).totalActual, 120);
assert.equal(qty(clean, ['A']).totalActual, 40);
assert.equal(qty(clean, ['A', 'B']).totalActual, 80);
assert.equal(qty(clean, ['A', 'B']).totalAssigned, 80);
assert.equal(qty(makeRoom([['a', 'A'], ['b', 'A'], ['c', 'C']]), ['A']).rows.length, 0);
assert.equal(qty(makeRoom([['a', 'A'], [undefined, 'A'], ['c', 'C']]), ['A']).totalActual, 40);
assert.equal(qty(makeRoom([[undefined, 'A'], ['b', 'B'], ['c', 'C']]), ['A']).totalActual, 40);
console.log('PASS Khối lượng: tính phần của đội, loại nhãn trùng mã và giữ toàn bộ tổng khi bỏ lọc.');

const ui = readFileSync(new URL('../src/components/WorkVolumeTab.tsx', import.meta.url), 'utf8');
const options = ui.slice(ui.indexOf('const detailVisibleRoomOptions'), ui.indexOf('const detailRows'));
const rows = ui.slice(ui.indexOf('const detailRows'), ui.indexOf('// Do not clear a saved breakdown'));
assert.doesNotMatch(options, /buildWorkVolumeSelectedTeamMatcher/);
assert.match(rows, /buildWorkVolumeSelectedTeamMatcher\(roomProgressList, detailTeamNames\)/);
assert.match(rows, /return scoped\.rows\.filter/);
