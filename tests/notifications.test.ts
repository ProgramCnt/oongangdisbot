import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NotificationStore } from '../src/notifications/store.js';

test('동시에 저장한 방송과 영상 기록을 재시작 후에도 유지한다', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'notice-test-'));
  t.after(() => rm(dir, { recursive: true }));
  const file = path.join(dir, 'state.json');
  const store = new NotificationStore(file);
  await Promise.all([store.initializeYouTube(['youtube:old']), store.markDelivered('chzzk:new'), store.markDelivered('youtube:new')]);
  const reloaded = new NotificationStore(file);
  assert.equal(reloaded.has('chzzk:new'), false);
  await reloaded.load();
  assert.ok(reloaded.isYouTubeInitialized);
  for (const id of ['youtube:old', 'chzzk:new', 'youtube:new']) assert.ok(reloaded.has(id));
});
