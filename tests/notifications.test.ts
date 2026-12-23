import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Client, MessageCreateOptions } from 'discord.js';
import { NotificationStore } from '../src/notifications/store.js';
import { NotificationService } from '../src/notifications/service.js';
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

test('방송 링크는 채널 ID를 사용하고 재시도 시 같은 nonce로 설정한 역할만 멘션한다', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'notice-test-'));
  t.after(() => rm(dir, { recursive: true }));
  const old = process.env;
  process.env = { CHZZK_CLIENT_ID: 'test', CHZZK_CLIENT_SECRET: 'test', CHZZK_CHANNEL_ID: 'target',
    CHZZK_ALERT_CHANNEL_ID: 'room', NOTIFICATION_ROLE_ID: '123' };
  t.after(() => { process.env = old; });
  const sent: MessageCreateOptions[] = [];
  const channel = {
    isTextBased: () => true, isSendable: () => true, isDMBased: () => false,
    send: async (options: MessageCreateOptions) => {
      sent.push(options);
      if (sent.length === 1) throw new Error('응답 유실');
    },
  };
  const client = { channels: { fetch: async (id: string) => {
    assert.equal(id, 'room');
    return channel;
  } } } as unknown as Client<true>;
  t.mock.method(globalThis, 'fetch', async (input: URL) => Response.json({ content:
    input.searchParams.has('next') ? { data: [{ channelId: 'target', liveId: 42, liveTitle: '@everyone' }] }
      : { data: [{ channelId: 'other', liveId: 19 }], page: { next: 'page2' } }
  }));
  t.mock.method(globalThis, 'setInterval', () => ({ unref() {} }));
  const file = path.join(dir, 'state.json');
  await new NotificationService(client, new NotificationStore(file)).start();
  await new NotificationService(client, new NotificationStore(file)).start();
  assert.equal(sent.length, 2);
  assert.equal(sent[0]?.nonce, sent[1]?.nonce);
  assert.ok(sent[0]?.enforceNonce && sent[0]?.nonce);
  assert.match(sent[0]!.content!, /https:\/\/chzzk\.naver\.com\/live\/target$/);
  assert.deepEqual(sent[0]?.allowedMentions, { parse: [], roles: ['123'] });
  const saved = new NotificationStore(file);
  await saved.load();
  assert.ok(saved.has('chzzk:42'));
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
