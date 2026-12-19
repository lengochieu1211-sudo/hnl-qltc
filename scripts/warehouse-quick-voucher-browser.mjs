import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const port = await new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    server.close(() => resolve(port));
  });
});
const origin = 'http://127.0.0.1:' + port;
const url = origin + '/scripts/fixtures/warehouse-quick-voucher/';
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_APP_ENV: 'DEV', VITE_RUNTIME_BACKEND: 'firebase-only', VITE_USE_FIREBASE_EMULATORS: 'true', VITE_FIREBASE_EMULATOR_PROJECT_ID: 'demo-hnl-qltc-dev' },
});
let browser;
try {
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(url)).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert(ready, 'Fixture did not start');
  browser = await chromium.launch();
  for (const width of [1280, 393]) {
    const context = await browser.newContext({ viewport: { width, height: 852 }, locale: 'vi-VN', hasTouch: width === 393, isMobile: width === 393 });
    await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    const grid = page.locator('[data-hnl-pc-v32-window="quick-grid"]');
    const open = async () => {
      await page.getByRole('button', { name: 'Quản lý dữ liệu', exact: true }).click();
      await page.getByText('Bảng chỉnh nhanh', { exact: true }).first().click();
      await grid.getByRole('button', { name: 'Nhập kho', exact: true }).click();
    };
    const cell = (id, key) => grid.locator(`[data-quick-grid-cell][data-row-key="${id}"][data-column-key="${key}"]`);
    const field = (id, key) => cell(id, key).locator('input');
    const select = async (id, name) => {
      await cell(id, 'materialName').dblclick();
      await cell(id, 'materialName').locator('select').selectOption({ label: name });
    };
    const verify = async (id, name, unit) => {
      assert.equal(await field(id, 'currentDisplayName').inputValue(), name, 'Wrong current name');
      assert.equal(await field(id, 'unit').inputValue(), unit, 'Wrong unit');
      assert.equal(await field(id, 'unit').getAttribute('readonly'), '', 'Unit must stay read-only');
    };
    const save = grid.getByRole('button', { name: /^Lưu thay đổi/ });
    const commit = async () => {
      await page.evaluate(() => { delete document.body.dataset.savedVouchers; });
      await save.click();
      await page.getByRole('button', { name: 'Đồng ý', exact: true }).click();
      await page.waitForFunction(() => Boolean(document.body.dataset.savedVouchers));
      return JSON.parse(await page.locator('body').getAttribute('data-saved-vouchers'));
    };
    await open();
    await verify('material-voucher', 'Thạch cao đang dùng', 'Tấm');

    // A second-client catalog and voucher update while a locally edited note is open.
    await cell('material-voucher', 'notes').dblclick();
    await field('material-voucher', 'notes').fill('Giữ bản nháp ghi chú');
    await field('material-voucher', 'notes').blur();
    await page.evaluate(() => window.dispatchEvent(new Event('fixture-sync')));
    // Dispatch completion is not a React commit. Wait for both fixture inputs,
    // then require the real grid to render the exact new name and unit.
    await page.locator('[data-fixture-warehouse-sync="committed"]').waitFor({ state: 'attached', timeout: 5000 });
    await page.waitForFunction(() => {
      const row = '[data-hnl-pc-v32-window="quick-grid"] [data-quick-grid-cell][data-row-key="material-voucher"]';
      const inputValue = key => document.querySelector(row + '[data-column-key="' + key + '"] input')?.value;
      return inputValue('currentDisplayName') === 'Thạch cao sau đồng bộ' && inputValue('unit') === 'Bao';
    }, null, { timeout: 5000 });
    await verify('material-voucher', 'Thạch cao sau đồng bộ', 'Bao');
    assert.equal(await field('material-voucher', 'notes').inputValue(), 'Giữ bản nháp ghi chú');
    const [untouched] = await commit();
    assert.deepEqual([untouched.materialId, untouched.materialName, untouched.unit, untouched.quantity, untouched.inputExpressions.quantity],
      ['MAT-A', 'Thạch cao tên gốc', 'Bao', 6, '2*3']);

    // Ambiguous same-name material IDs never inherit the previous unit.
    await select('material-voucher', 'Trùng tên');
    await verify('material-voucher', '', '');
    assert(await save.isDisabled());
    await select('material-voucher', 'Vít hộp mới');
    await verify('material-voucher', 'Vít hộp mới', 'Hộp');
    await select('equipment-voucher', 'Máy mới');
    await verify('equipment-voucher', 'Máy mới', 'Bộ');
    const updates = await commit();
    assert.deepEqual(updates.map(row => [row.id, row.materialName, row.unit, row.quantity, row.inputExpressions.quantity]), [
      ['material-voucher', 'Vít hộp mới', 'Hộp', 6, '2*3'],
      ['equipment-voucher', 'Máy mới', 'Bộ', 6, '2*3'],
    ]);
    assert.equal(updates[0].materialId, 'MAT-B');
    await verify('material-voucher', 'Vít hộp mới', 'Hộp');
    await verify('equipment-voucher', 'Máy mới', 'Bộ');
    await grid.getByRole('button', { name: 'Xuất kho', exact: true }).click();
    await verify('equipment-reference', 'Máy mới', 'Bộ');
    assert.deepEqual(errors, []);
    await context.close();
    console.log('PASS quick voucher name/unit ' + width + 'px');
  }
} finally {
  await browser?.close();
  vite.kill();
}
