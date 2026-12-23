import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NotificationStore } from '../src/notifications/store.js';
import { getYouTubeUploads } from '../src/notifications/sources.js';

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

test('YouTube는 공개 영상을 포함하고 라이브, 다시보기, 비공개 영상을 제외한다', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    if (url.pathname.endsWith('/channels')) return Response.json({ items: [{ contentDetails: { relatedPlaylists: { uploads: 'list' } } }] });
    if (url.pathname.endsWith('/playlistItems')) return Response.json({ items: ['short','long','private','live','replay'].map(videoId => ({ contentDetails: { videoId } })) });
    const pub = { privacyStatus: 'public' };
    return Response.json({ items: [
      { id: 'short', status: pub }, { id: 'long', status: pub }, { id: 'private', status: { privacyStatus: 'private' } },
      { id: 'live', status: pub, liveStreamingDetails: { actualStartTime: 'now' } },
      { id: 'replay', status: pub, liveStreamingDetails: { actualEndTime: 'then' } },
    ] });
  });
  assert.deepEqual((await getYouTubeUploads('channel', 'dummy')).map(v => v.id), ['short', 'long']);
});
