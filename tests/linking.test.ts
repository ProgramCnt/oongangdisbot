import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Client } from 'discord.js';
import { createLink, consumeLink } from '../src/linking/state.js';
import { startAccountLinkServer } from '../src/linking/server.js';
import { LinkStore } from '../src/linking/store.js';

test('같은 서버에서 재발급한 이전 링크와 10분이 지난 링크는 만료된다', (t) => {
  const start = Date.now();
  const now = t.mock.method(Date, 'now', () => start);
  const first = createLink('one', 'user');
  const other = createLink('two', 'user');
  const next = createLink('one', 'user');
  assert.equal(consumeLink(first), undefined);
  assert.equal(consumeLink(other)?.guildId, 'two');
  now.mock.mockImplementation(() => start + 600_000);
  assert.equal(consumeLink(next), undefined);
});

test('인증 성공 시 요청한 멤버만 변경하고 링크 재사용은 거부한다', async () => {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  process.env.CHZZK_CLIENT_ID = 'test-id';
  process.env.CHZZK_CLIENT_SECRET = 'test-secret';
  process.env.CHZZK_REDIRECT_URI = `http://localhost:${port}/callback`;
  process.env.LINK_PORT = String(port);
  process.env.LINK_HOST = '127.0.0.1';
  let changed = '';
  let manageable = true;
  const client = { guilds: { fetch: async (guildId: string) => {
    assert.equal(guildId, 'guild-1');
    return { members: { fetch: async (userId: string) => {
      assert.equal(userId, 'user-1');
      return { manageable, setNickname: async (name: string) => { changed = name; } };
    } } };
  } } } as unknown as Client;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith('https://openapi.chzzk.naver.com/auth/v1/token')) {
      assert.equal(init?.method, 'POST');
      return Response.json({ code: 200, content: { accessToken: 'test-token' } });
    }
    if (url.startsWith('https://openapi.chzzk.naver.com/open/v1/users/me')) {
      assert.deepEqual(init?.headers, { Authorization: 'Bearer test-token' });
      return Response.json({ code: 200, content: { channelId: 'channel', channelName: '치지직 이름' } });
    }
    return originalFetch(input, init);
  };
  const directory = await mkdtemp(path.join(os.tmpdir(), 'chzzk-link-test-'));
  const store = new LinkStore(path.join(directory, 'links.json'));
  const server = await startAccountLinkServer(client, store);
  try {
    const state = createLink('guild-1', 'user-1');
    const callback = `http://127.0.0.1:${port}/callback?code=test-code&state=${state}`;
    assert.equal((await fetch(callback)).status, 200);
    assert.equal(changed, '치지직 이름');
    assert.equal(await new LinkStore(path.join(directory, 'links.json')).get('guild-1', 'user-1'), 'channel');
    assert.equal((await fetch(callback)).status, 400);
    assert.equal((await fetch(`http://127.0.0.1:${port}/callback?code=test&state=invalid`)).status, 400);
    manageable = false;
    changed = '';
    const denied = await fetch(`http://127.0.0.1:${port}/callback?code=test&state=${createLink('guild-1', 'user-1')}`);
    assert.equal(denied.status, 403);
    assert.match(await denied.text(), /서버 소유자/);
    assert.equal(changed, '');
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true });
  }
});
