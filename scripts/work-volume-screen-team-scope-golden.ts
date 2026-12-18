import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildWorkVolumeSelectedTeamMatcher, computeWorkVolumeDetailBreakdown } from '../src/utils/workVolumeComputation';
import type { RoomProgressItem, RoomSubItem, WorkVolume } from '../src/types';

const work: WorkVolume = {
  id: 'WV', title: 'Vách', floor: 'Tầng thử', unit: 'm²', category: 'Vách',
  planned: 120, actual: 0, unitPrice: 0, status: 'Chưa thi công',
};
const makeRoom = (crew: Array<[string | undefined, string]>): RoomProgressItem => ({
  id: 'ROOM', roomName: 'Phòng thử', floorId: 'F', floorName: 'Tầng thử',
  workCategoryId: 'WV', workCategory: 'Vách', categoryVolumes: { WV: 120 },
  categoryVolumeUnits: { WV: 'm²' }, assignedTeam: 'B', teamId: 'b',
  x: 0, y: 0, width: 100, height: 100, updatedAt: 1,
  frameStatus: 'Chưa làm', boardStatus: 'Chưa làm', inspectionStatus: 'Chưa nghiệm thu',
  subItems: crew.map<RoomSubItem>(([teamId, assignedTeam], i) => ({
    id: 'S' + i, name: 'Công đoạn ' + i, workCategoryId: 'WV', teamId,
    assignedTeam, status: 'Đã hoàn thành', workVolume: 40, volumeUnit: 'm²',
  })),
});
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
