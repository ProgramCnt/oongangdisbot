import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { test } from 'node:test';
import type { Client } from 'discord.js';
import { createLink } from '../src/linking/state.js';
import { startAccountLinkServer } from '../src/linking/server.js';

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
  const client = { guilds: { fetch: async (guildId: string) => {
    assert.equal(guildId, 'guild-1');
    return { members: { fetch: async (userId: string) => {
      assert.equal(userId, 'user-1');
      return { manageable: true, setNickname: async (name: string) => { changed = name; } };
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
  const server = await startAccountLinkServer(client);
  try {
    const state = createLink('guild-1', 'user-1');
    const callback = `http://127.0.0.1:${port}/callback?code=test-code&state=${state}`;
    assert.equal((await fetch(callback)).status, 200);
    assert.equal(changed, '치지직 이름');
    assert.equal((await fetch(callback)).status, 400);
    assert.equal((await fetch(`http://127.0.0.1:${port}/callback?code=test&state=invalid`)).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  }
});
