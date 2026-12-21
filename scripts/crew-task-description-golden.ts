import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderCrewPhotoAppendix } from '../src/utils/crewPhotoPrintAppendix.ts';
import { formatCrewTaskDescription, getCrewTaskDescription, sanitizeCrewTaskDescriptionText } from '../src/utils/crewTaskDescription.ts';

assert.equal(
  formatCrewTaskDescription({ categoryName: 'Đóng vách', subItems: [] }),
  'Đóng vách',
  'Không được sinh ngoặc rỗng khi công việc không có công đoạn con',
);

assert.equal(
  formatCrewTaskDescription({ categoryName: 'Đóng vách', subItems: ['Bắn khung'] }),
  'Đóng vách (Bắn khung)',
  'Phải giữ công đoạn con khi có dữ liệu',
);

assert.equal(
  formatCrewTaskDescription({ categoryName: 'Đóng vách', subItems: [' Bắn khung ', '', '  ', 'Bắn tấm'] }),
  'Đóng vách (Bắn khung, Bắn tấm)',
  'Phải bỏ công đoạn con rỗng và chuẩn hóa khoảng trắng',
);

assert.equal(
  formatCrewTaskDescription({ categoryName: '  Đóng vách  ', subItems: null }),
  'Đóng vách',
  'Tên công việc phải được trim mà không thêm ngoặc rỗng',
);

assert.equal(
  sanitizeCrewTaskDescriptionText('[Tầng 1]: Đóng vách (); Bả matit (Lớp 1) | [Tầng 2]: Vệ sinh ()'),
  '[Tầng 1]: Đóng vách; Bả matit (Lớp 1) | [Tầng 2]: Vệ sinh',
  'Persistence boundary phải xóa ngoặc rỗng legacy nhưng giữ ngoặc có nội dung',
);

assert.equal(
  sanitizeCrewTaskDescriptionText('  Thi công thạch cao ()  '),
  'Thi công thạch cao',
  'Persistence boundary phải trim và bỏ ngoặc rỗng ở cuối chuỗi',
);

console.log('Crew task description golden: PASS');

// Regression for the custom main-category/sub-item picker inside the crew form.
// A nested <form> or submit button sends the entire crew record and closes it.
const crewTabSource = readFileSync(new URL('../src/components/CrewTabBase.tsx', import.meta.url), 'utf8');
const customEntryStart = crewTabSource.indexOf('{crewCustomEntry ? (');
const customEntryEnd = crewTabSource.indexOf(') : (', customEntryStart);
assert(customEntryStart !== -1 && customEntryEnd > customEntryStart, 'Crew custom name entry must exist');
const customEntry = crewTabSource.slice(customEntryStart, customEntryEnd);
assert(!/<form\b/i.test(customEntry), 'Custom name entry must not nest a form inside crew log form');
assert(!/<button[^>]+type="submit"/i.test(customEntry), 'Custom name confirm must not submit crew log');
assert(customEntry.includes('<button type="button" onClick={confirmCustomName}'), 'Custom name must confirm without submitting crew log');
assert(customEntry.includes("e.key !== 'Enter'") && customEntry.includes('e.preventDefault()') && customEntry.includes('e.stopPropagation()') && customEntry.includes('!e.nativeEvent.isComposing'), 'Enter must not submit crew log, including during Vietnamese IME composition');
assert(crewTabSource.includes('const duplicate = fw.categories.some('), 'Avoid duplicate category names on the same floor');
assert(crewTabSource.includes('selected.subItems.some(existing => normalizeLinkText(existing) === normalizeLinkText(normalizedName))'), 'Do not add duplicate sub-items');
console.log('Crew custom category/sub-item picker submit regression: PASS');

// The rename handler updates structured floor links by ID; the snapshot remains
// stale, including another floor that legitimately still has the old name.
const renamed = {
  taskDescription: '[Tầng cũ]: Trần (Khung) | [Tầng cũ]: Vách',
  notes: 'Đối chiếu bản vẽ Tầng cũ',
  floorWorks: [
    { floorId: 'renamed', floorName: 'Tầng mới', categories: [{ categoryName: 'Trần', subItems: ['Khung'] }] },
    { floorId: 'untouched', floorName: 'Tầng cũ', categories: [{ categoryName: 'Vách', subItems: [] }] },
  ],
};
const beforeRender = JSON.stringify(renamed);
assert.equal(getCrewTaskDescription(renamed), '[Tầng mới]: Trần (Khung) | [Tầng cũ]: Vách');
assert.equal(JSON.stringify(renamed), beforeRender, 'Rendering must not change notes, keys, or stored snapshot');
const manual = { taskDescription: '  Kiểm tra [Tầng cũ]: đúng như bản vẽ  ' };
assert.equal(getCrewTaskDescription(manual), manual.taskDescription);
assert.equal(getCrewTaskDescription({ ...manual, floorWorks: [] }), manual.taskDescription);
assert.equal(getCrewTaskDescription({ ...manual, floorWorks: [{ floorId: 'empty', floorName: 'Tầng mới', categories: [] }] }), manual.taskDescription);
assert.equal(getCrewTaskDescription({ ...manual, floorWorks: [renamed.floorWorks[0], { floorId: 'empty', floorName: 'Tầng khác', categories: [] }] }), '[Tầng mới]: Trần (Khung)');
assert.equal(crewTabSource.match(/getCrewTaskDescription\((?:record|log)\)/g)?.length, 3,
  'Daily cards, source log and plain-text share must all render the same current text');
const excelSource = readFileSync(new URL('../src/utils/excelExport.ts', import.meta.url), 'utf8');
assert.equal(excelSource.match(/'Nhiệm Vụ \/ (?:Hạng Mục|Công Việc)': getCrewTaskDescription\(/g)?.length, 5);
const pdfSource = readFileSync(new URL('../src/components/ExportPdfModal.tsx', import.meta.url), 'utf8');
assert.match(pdfSource, /escapeHtml\(getCrewTaskDescription\(c\)\)/,
  'The report table must still escape the current structured crew text');
assert.match(pdfSource, /task: getCrewTaskDescription\(record\)/,
  'The crew photo appendix must use the same current structured crew text');
const photoReport=renderCrewPhotoAppendix([{
  date:'21/12/2026',team:'Đội A & B',floor:'Tầng < 2',workers:2,
  task:getCrewTaskDescription(renamed)+' & < > "',
  photos:['data:image/png;base64,AA=='],
}]);
assert(photoReport.includes('Đội A &amp; B')&&photoReport.includes('Tầng &lt; 2')
  &&photoReport.includes('[Tầng mới]: Trần (Khung) | [Tầng cũ]: Vách &amp; &lt; &gt; &quot;'),
  'The paginated appendix must retain updated task labels and HTML escaping');
console.log('Crew renamed floor display/share/Excel/PDF golden: PASS');
