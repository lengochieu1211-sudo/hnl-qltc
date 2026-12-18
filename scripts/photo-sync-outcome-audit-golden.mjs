import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const cloud = readFileSync(new URL('../src/lib/photoCloudSync.ts', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const statusSource = cloud.match(/export function missingPhotoBinaryStatus[^\n]*\n([\s\S]*?)\n}/)?.[1];
assert.ok(statusSource);
const status = new Function('result', statusSource);
assert.equal(status({ missingBinary: 0 }), null);
assert.deepEqual(status({ missingBinary: 2 }), {
  phase: 'error', pending: 2, message: '2 ảnh chưa đồng bộ vì không tìm thấy tệp gốc.',
});
assert.equal((app.match(/missingPhotoBinaryStatus\(result\)/g) || []).length, 3);
assert.match(cloud, /if \(message.startsWith\('PHOTO_BINARY_UNRECOVERABLE:'\)\) \{\s*missingBinary\+\+/);
assert.match(cloud, /if \(photoUnrecoverableThisSession.has\(missingKey\)\)[\s\S]*?missingBinary\+\+/);
assert.match(cloud, /return \{ uploaded, skipped, migratedToStorage, failed, missingBinary,/);

const windowExpression = cloud.match(/const quietWindowRemaining = ([^;]+);/)?.[1];
const timerExpression = cloud.match(/\}, (Math.max\(PHOTO_INITIAL_SYNC_DELAY_MS, quietWindowRemaining\))\);/)?.[1];
assert.ok(windowExpression && timerExpression);
const delay = new Function('lastSyncAt', 'now', 'PHOTO_INITIAL_SYNC_MIN_INTERVAL_MS', 'PHOTO_INITIAL_SYNC_DELAY_MS',
  'const Date = { now: () => now }; const quietWindowRemaining = ' + windowExpression + '; return ' + timerExpression + ';');
assert.equal(delay(0, 10000, 300000, 1200), 1200);
assert.equal(delay(10000, 40000, 300000, 1200), 270000);
assert.equal(delay(10000, 309999, 300000, 1200), 1200);
assert.match(cloud, /if \(delayedSyncTimer\) clearTimeout\(delayedSyncTimer\);/);
const scheduledRun = cloud.slice(cloud.indexOf('const run = () =>', cloud.indexOf('const scheduleInitialUpload')));
assert.ok(scheduledRun.indexOf('if (cancelled)') < scheduledRun.indexOf('syncProjectPhotosToCloud(projectId)'));
assert.match(scheduledRun, /syncProjectPhotosToCloud\(projectId\)\s*\.then\(\(result\) => \{\s*if \(cancelled\) return;/);
assert.doesNotMatch(cloud, /if \(Date.now\(\) - lastSyncAt < PHOTO_INITIAL_SYNC_MIN_INTERVAL_MS\) \{\s*initialUploadNeeded = false/);
console.log('PASS: unrecoverable is distinct from success and quiet-window flush retains pending work');

const reconnect = app.slice(app.indexOf('const photoUserId = getCurrentRealFirebaseUser()?.uid;'), app.indexOf("window.removeEventListener('online', retryWhenOnline)", app.indexOf('const photoUserId = getCurrentRealFirebaseUser()?.uid;')));
const scopeExpression = reconnect.match(/const stillCurrent = \(\) => ([^;]+);/)?.[1];
assert.ok(scopeExpression);
const inScope = new Function('cancelled','activeProjectIdRef','photoProjectId','getCurrentRealFirebaseUser','photoUserId','return '+scopeExpression);
assert.ok(inScope(false,{current:'A'},'A',()=>({uid:'u1'}),'u1'));
assert.equal(inScope(false,{current:'B'},'A',()=>({uid:'u1'}),'u1'),false);
assert.equal(inScope(false,{current:'A'},'A',()=>({uid:'u2'}),'u1'),false);
assert.equal(inScope(true,{current:'A'},'A',()=>({uid:'u1'}),'u1'),false);
assert.match(reconnect,/if \(!stillCurrent\(\)\) return;/);
assert.match(reconnect,/if \(stillCurrent\(\)\) setPhotoCloudStatus/);
assert.match(reconnect,/cancelled = true;/);
