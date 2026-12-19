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
const url = origin + '/scripts/fixtures/guide-local/';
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
  const portable = process.env.CHROMIUM_MODULE
    ? (await import(process.env.CHROMIUM_MODULE)).default
    : null;
  for (const width of [1280, 393]) {
    browser = await chromium.launch(portable
      ? { executablePath: await portable.executablePath(), args: [...portable.args, '--no-proxy-server'] }
      : { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--no-proxy-server'] });
    const context = await browser.newContext({ viewport: { width, height: width === 393 ? 852 : 800 }, locale: 'vi-VN', serviceWorkers:'block', hasTouch: width === 393, isMobile: width === 393 });
    await context.route('**/*', async route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    const page = await context.newPage();
    const errors = [];
    const imageRequests = [];
    page.on('request', request => {
      const imagePath = new URL(request.url()).pathname;
      if (imagePath.startsWith('/user-guide/')) imageRequests.push(imagePath);
    });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', m => { if(m.type()==='error') console.log('CHROME',m.text()); });
    await page.goto(url, {waitUntil:'domcontentloaded',timeout:90000});
    const mobile = width === 393;
    await page.locator(`[data-hnl-guide-platform="${mobile ? 'mobile' : 'pc'}"][aria-pressed="true"]`).waitFor();
    const search = page.getByRole('searchbox');
    await page.locator('[data-hnl-guide-load-image="true"]').waitFor();
    assert.equal(await page.locator('img[src^="/user-guide/"]').count(), 0, 'Never mount images on initial open');
    await search.fill('bang chinh nhanh');
    assert.equal(await page.locator('img[src^="/user-guide/"]').count(), 0, 'Search must not mount images');
    assert.deepEqual(imageRequests, [], 'Only explicit choices can request images');
    await page.locator('[data-hnl-guide-topic="stock-quick-edit"]').click();
    const article = page.locator('[data-hnl-guide-current-topic="stock-quick-edit"]');
    await article.locator('[data-hnl-guide-checks]').getByRole('heading', {name:'Kiểm tra sau thao tác'}).waitFor();
    const img = article.getByRole('img');
    await img.scrollIntoViewIfNeeded();
    await img.evaluate(el => el.decode());
    const src = await img.getAttribute('src');
    assert.match(src, mobile ? /393x852/ : /1280x800/);
    assert.deepEqual(imageRequests, [src], 'Click loads only the chosen topic and device');
    const fullSize = article.getByRole('link', {name: 'Mở ảnh cỡ đầy đủ'});
    assert.equal(await fullSize.getAttribute('href'), src);
    assert.equal(await fullSize.getAttribute('rel'), 'noopener noreferrer');
    const opposite = mobile ? 'pc' : 'mobile';
    await page.locator(`[data-hnl-guide-platform="${opposite}"]`).click();
    await article.locator(`[data-hnl-guide-steps="${opposite}"]`).waitFor();
    await search.fill('ghi de hoan toan');
    const restore = page.locator('[data-hnl-guide-topic="settings-json-restore"]');
    await restore.click();
    await page.getByText(/Tạo dự án mới độc lập/).first().waitFor();
    const requestsBeforeNextSearch = imageRequests.length;
    await search.fill('Danh sách khối lượng');
    assert.equal(await page.locator('img[src^="/user-guide/"]').count(), 0, 'Switching search resets permission to fetch an image');
    assert.equal(imageRequests.length, requestsBeforeNextSearch, 'Search does not request the next topic automatically');
    const volume = page.locator('[data-hnl-guide-topic="volume-list"]');
    await volume.click();
    await page.locator('[data-hnl-guide-platform="pc"]').click();
    const volumeShot = page.locator('[data-hnl-guide-current-topic="volume-list"] [data-hnl-guide-image-device="mobile"]');
    await volumeShot.getByText('Ảnh chụp trên điện thoại.', {exact:true}).waitFor();
    await volumeShot.getByRole('img').scrollIntoViewIfNeeded();
    await volumeShot.getByRole('img').evaluate(el => el.decode());
    await search.fill('zzzznotopic');
    await page.getByText(/Không có chủ đề khớp/).waitFor();
    await search.fill('bang chinh nhanh');
    await page.locator('[data-hnl-guide-topic="stock-quick-edit"]').click();
    await page.locator(`[data-hnl-guide-platform="${mobile ? 'mobile' : 'pc'}"]`).click();
    if (mobile) await article.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    // Verify every topic on the actual guide UI, not only metadata coverage.
    await search.fill('');
    await page.getByRole('button',{name:'Mở tất cả',exact:true}).click();
    await page.locator(`[data-hnl-guide-platform="${mobile ? 'mobile' : 'pc'}"]`).click();
    const ids = await page.locator('[data-hnl-guide-topic]').evaluateAll(els => els.map(el=>el.getAttribute('data-hnl-guide-topic')));
    assert.equal(ids.length,74);
    for (const id of ids) {
      const from = imageRequests.length;
      await page.locator(`[data-hnl-guide-topic="${id}"]`).click();
      const current = page.locator(`[data-hnl-guide-current-topic="${id}"]`);
      const picture = current.getByRole('img');
      const file = await picture.getAttribute('src');
      assert(file?.startsWith('/user-guide/'));
      await picture.scrollIntoViewIfNeeded();
      await picture.evaluate(el=>el.decode()).catch(error => {
        throw new Error(`Cannot decode ${width}px topic ${id} image ${file}; recent requests ${JSON.stringify(imageRequests.slice(from))}`, {cause:error});
      });
      assert(await picture.evaluate(el=>el.complete && el.naturalWidth>0), 'Selected screenshot must have pixels');
      assert(imageRequests.slice(from).every(path => path === file), 'An unselected topic requested a screenshot: '+id);
      assert.equal(await current.getByRole('link',{name:'Mở ảnh cỡ đầy đủ'}).getAttribute('href'),file);
      assert.equal(await page.locator('img[src^="/user-guide/"]').count(),1);
    }
    assert.match(await page.locator('[data-hnl-user-guide]').innerText(),/74 chủ đề có ảnh chụp kiểm thử/);
    console.log(`GUIDE all 74 screenshots decoded: ${width}px`);
    assert.deepEqual(errors, []);
    const dimensions = page.viewportSize();
    if (process.argv[2]) await page.screenshot({path:`${process.argv[2]}/guide-check-${width}x${dimensions.height}.png`, animations:'disabled'});
    console.log(`HNL GUIDE ${width}px PASS: device, search, screenshot, full-size link, restore and no results`);
    await browser.close();
    browser = undefined;
  }
} finally {
  await browser?.close();
  vite.kill();
}
