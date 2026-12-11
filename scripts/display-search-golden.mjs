import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { displaySearchTokens, matchesDisplaySearch, normalizeDisplaySearch, matchesDisplaySearchWithinField } from '../src/utils/displaySearch.ts';

const matches = (query, ...fields) => matchesDisplaySearch(displaySearchTokens(query), ...fields);
const cases = [
  ['binh', ['Bình chữa cháy'], true],
  ['BINH CHUA CHAY', ['Bình chữa cháy'], true],
  ['cháy bình', ['Bình chữa cháy'], true],
  ['  binh   chay  ', ['Bình chữa cháy'], true],
  ['binh binh', ['Bình chữa cháy'], true],
  ['den', ['Đèn chiếu sáng'], true],
  ['DINH', ['Đinh bê tông'], true],
  ['thach cao', ['Tấm thạch cao'], true],
  ['nguyen tang 2', ['Đội Nguyễn Văn', 'Tầng 2'], true],
  ['tang 3', ['Tầng 2'], false],
  ['tang 2', ['Tầng 20'], false],
  ['tam nhom a', ['Tấm nhóm B'], false],
  ['a nhom tam', ['Tấm nhóm A'], true],
  ['a', ['Tấm nhóm B'], true],
  ['m8', ['Ty ren M8'], true],
  ['m8', ['Ty ren M6'], false],
  ['25mm', ['Vít đen 25mm'], true],
  ['px-001', ['PX-001'], true],
  ['px001', ['PX-001'], false],
  ['11/12/2026', ['11/12/2026'], true],
  ['11-12', ['11/12/2026'], false],
  ['2026-12-11', ['2026-12-11'], true],
  ['@example.com', ['abc@example.com'], true],
  ['a.b', ['a-b'], false],
  ['bình'.normalize('NFD'), ['Bình chữa cháy'], true],
  ['   ', [null, undefined], true],
  ['', [], true],
  ['0', [0], true],
  ['null', [null, undefined], false],
  ['khong co', ['Bình chữa cháy'], false],
  ['bình máy', ['Bình chữa cháy', 'Máy khoan'], true],
  ['a+b', ['A+B'], true],
  ['a+b', ['A B'], false],
];
for (const [query, fields, expected] of cases) assert.equal(matches(query, ...fields), expected, String(query));
assert.equal(normalizeDisplaySearch('ĐẶNG   VĂN'), 'dang van');
const records = Object.freeze([Object.freeze({id:'1', name:'Đèn'}),Object.freeze({id:'2',name:'Dền'})]);
assert.deepEqual(records.filter(x=>matches('den',x.name)).map(x=>x.id), ['1','2']);
assert.equal(records[0].name, 'Đèn');
const modules = [
  'src/components/WarehouseTab.tsx','src/components/MaterialNormModal.tsx','src/components/EquipmentCatalogPanel.tsx',
  'src/components/WarehouseOrderSheet.tsx','src/components/CatalogTemplatePickerModal.tsx','src/components/ProjectManagerModal.tsx',
  'src/components/MultiProjectOverview.tsx','src/components/WorkVolumeTab.tsx','src/components/CrewTabBase.tsx',
  'src/components/QuickEditGridModal.tsx','src/components/NotificationCenterModal.tsx','src/components/ConflictMergeModal.tsx',
  'src/components/SecurityModal.tsx','src/healthCenter/HealthCenterPanelBase.tsx','src/components/UserGuideCenter.tsx','src/lib/chatService.ts',
];
for(const path of modules) {
  const source = readFileSync(path,'utf8');
  assert.match(source,/import \{ displaySearchTokens, matchesDisplaySearch(?:, matchesDisplaySearchWithinField)? \} from '..\/utils\/displaySearch'/,path);
  assert.match(source,/matchesDisplaySearch\(/,path);
}
const scoped = displaySearchTokens('tam nhom a');
assert.equal(matchesDisplaySearchWithinField(scoped,'Tấm nhóm B','Kho A','Fixture','PAGE-0059'),false);
assert.equal(matchesDisplaySearchWithinField(scoped,'Tấm nhóm A','Kho A','Fixture','PAGE-0001'),true);
assert.equal(matchesDisplaySearchWithinField(displaySearchTokens('chay binh'),'Bình chữa cháy','Tầng 2'),true);
const warehouse=readFileSync(modules[0],'utf8');
assert.match(warehouse,/const matchesSearch = matchesDisplaySearchWithinField\(searchTokens,/);
assert.match(warehouse,/matchesWarehouseVoucherDate\(item.date, q\)/);
assert.match(warehouse,/isWarehouseVoucherDateInRange\(item.date, warehouseFromDate, warehouseToDate\)/);
assert.match(warehouse,/return matchesType && matchesKind && matchesSearch && matchesDateRange/);
assert.match(warehouse,/filteredInventory\.slice\(/);
assert.match(warehouse,/normalizeMaterialSearch\(norm.materialName\)/);
const crew=readFileSync('src/components/CrewTabBase.tsx','utf8');
assert.match(crew,/normalizeLinkText\(category.categoryName\) === normalizeLinkText\(normalizedName\)/);
const chat=readFileSync('src/lib/chatService.ts','utf8');
const mention=chat.slice(chat.indexOf('export async function findMentionableMembers'));
assert.match(mention,/collection\(db, 'projects', projectId, 'members'\)/);
assert.match(mention,/data\?\.active === false/);
assert.match(mention,/email\.includes\(q\)/);
assert.match(mention,/slice\(0, 20\)/);
const chatUi=readFileSync('src/features/chat/ChatTab.tsx','utf8');
assert.match(chatUi,/mentionRequest === mentionRequestRef.current && mentionScopeRef.current === activeProjectId/);
console.log('Vietnamese display search golden: '+cases.length+' matching cases + identity/punctuation/date/pagination/scope wiring PASS (static integration; no authenticated browser runtime)');
