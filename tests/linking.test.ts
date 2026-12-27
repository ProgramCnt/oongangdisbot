import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ButtonInteraction, Client, GuildMember } from 'discord.js';
import { createLink, consumeLink } from '../src/linking/state.js';
import { startAccountLinkServer } from '../src/linking/server.js';
import { LinkStore } from '../src/linking/store.js';
import { beginLink, linkPanel, refreshNickname, LINK_BUTTON, REFRESH_BUTTON } from '../src/linking/buttons.js';
import { grantLinkRole } from '../src/linking/role.js';
import { MessageFlags } from 'discord.js';

test('인증 패널은 지정 서버에만 역할을 안내하고 두 버튼과 멘션 차단을 유지한다', t => {
  const old = process.env;
  const id = '123456789012345678';
  process.env = { GUILD_ID: 'other', CHZZK_LINK_ROLE_GUILD_ID: 'guild', CHZZK_LINK_ROLE_ID: id };
  t.after(() => { process.env = old; });
  const panel = linkPanel('guild');
  assert.ok(panel.embeds[0]!.toJSON().description?.includes(id));
  assert.match(panel.embeds[0]!.toJSON().footer!.text, /10분/);
  assert.deepEqual(panel.allowedMentions.parse, []);
  assert.deepEqual(panel.components[0]!.toJSON().components.map(b => 'custom_id' in b && b.custom_id),
    [LINK_BUTTON, REFRESH_BUTTON]);
  assert.ok(!linkPanel('other').embeds[0]!.toJSON().description?.includes(id));
});

test('인증 역할은 지정 서버에서만 부여하고 기존 역할, 잘못된 설정과 권한 오류를 구분한다', async t => {
  const old = process.env;
  const id = '123456789012345678';
  process.env = { GUILD_ID: 'guild', CHZZK_LINK_ROLE_ID: id };
  t.after(() => { process.env = old; });
  t.mock.method(console, 'warn', () => {});
  const added: string[] = [];
  const role = { editable: true, managed: false, permissions: { bitfield: 0n } };
  const member = {
    guild: { id: 'guild', roles: { fetch: async () => role } },
    roles: { cache: new Set<string>(), add: async (value: string) => { added.push(value); } },
  };
  const grant = (guild = 'guild') => grantLinkRole(member as unknown as GuildMember, guild);
  assert.equal(await grant('other'), '');
  role.editable = false;
  assert.match(await grant(), /부여하지 못했습니다/);
  role.editable = true;
  role.permissions.bitfield = 8n;
  assert.match(await grant(), /부여하지 못했습니다/);
  assert.deepEqual(added, []);
  role.permissions.bitfield = 1024n | 2048n;
  assert.match(await grant(), /적용되었습니다/);
  member.roles.cache.add(id);
  assert.match(await grant(), /이미 적용/);
  assert.deepEqual(added, [id]);
  delete process.env.CHZZK_LINK_ROLE_ID;
  assert.equal(await grant(), '');
});

test('모바일 인증 링크는 본인에게만 표시하고 등록된 HTTPS 콜백을 그대로 전달한다', async (t) => {
  const old = process.env;
  process.env = { CHZZK_CLIENT_ID: 'test-id', CHZZK_CLIENT_SECRET: 'test-secret', CHZZK_REDIRECT_URI: 'https://example.org/callback' };
  t.after(() => { process.env = old; });
  let content = '';
  await beginLink({
    guildId: 'test-guild', user: { id: 'tester' },
    reply: async (reply: { content: string; flags: number }) => {
      assert.equal(reply.flags, MessageFlags.Ephemeral);
      content = reply.content;
    },
  } as unknown as ButtonInteraction);
  const link = new URL(content.split('\n').at(-1)!);
  assert.equal(link.origin + link.pathname, 'https://chzzk.naver.com/account-interlock');
  assert.equal(link.searchParams.get('redirectUri'), 'https://example.org/callback');
  assert.ok(!content.includes('test-secret'));
  assert.equal(consumeLink(link.searchParams.get('state')!)?.userId, 'tester');
});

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

test('인증 성공 시 요청한 멤버만 변경하고 링크 재사용은 거부한다', async t => {
  const old = process.env;
  const roleId = '123456789012345678';
  process.env = { ...old, GUILD_ID: 'guild-1', CHZZK_LINK_ROLE_GUILD_ID: 'guild-1', CHZZK_LINK_ROLE_ID: roleId };
  t.after(() => { process.env = old; });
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
  const grants: string[] = [];
  const client = { guilds: { fetch: async (guildId: string) => {
    assert.equal(guildId, 'guild-1');
    return { members: { fetch: async (userId: string) => {
      assert.equal(userId, 'user-1');
      return {
        manageable, setNickname: async (name: string) => { changed = name; },
        guild: { id: guildId, roles: { fetch: async () => ({ editable: true, permissions: { bitfield: 0n } }) } },
        roles: { cache: new Set(), add: async (id: string) => { grants.push(id); } },
      };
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
    const response = await fetch(callback);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /인증 역할이 적용/);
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
    assert.deepEqual(grants, [roleId]);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true });
  }
});

test('갱신 버튼은 저장된 본인의 채널을 조회해 닉네임을 변경한다', async () => {
  process.env.CHZZK_CLIENT_ID = 'test-id';
  process.env.CHZZK_CLIENT_SECRET = 'test-secret';
  process.env.CHZZK_REDIRECT_URI = 'https://example.org/callback';
  const directory = await mkdtemp(path.join(os.tmpdir(), 'chzzk-refresh-test-'));
  const store = new LinkStore(path.join(directory, 'links.json'));
  await store.set('guild-1', 'user-1', 'channel-1');
  let changed = '';
  let reply = '';
  const interaction = {
    guildId: 'guild-1', user: { id: 'user-1' },
    guild: { members: { fetch: async (id: string) => {
      assert.equal(id, 'user-1');
      return { manageable: true, setNickname: async (name: string) => { changed = name; } };
    } } },
    deferReply: async () => {},
    editReply: async (value: string | { content: string }) => { reply = typeof value === 'string' ? value : value.content; },
  } as unknown as ButtonInteraction;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    assert.equal(url.searchParams.get('channelIds'), 'channel-1');
    return Response.json({ code: 200, content: { data: [{ channelId: 'channel-1', channelName: '새 치지직 이름' }] } });
  };
  try {
    await refreshNickname(interaction, store);
    assert.equal(changed, '새 치지직 이름');
    assert.match(reply, /갱신했습니다/);
    const unlinked = { ...interaction, user: { id: 'user-2' } } as ButtonInteraction;
    await refreshNickname(unlinked, store);
    assert.match(reply, /먼저 치지직 로그인으로 연동하기/);
    const owner = { ...interaction, guild: { members: { fetch: async () => ({ manageable: false }) } } } as unknown as ButtonInteraction;
    await refreshNickname(owner, store);
    assert.match(reply, /서버 소유자/);
  } finally {
    globalThis.fetch = originalFetch;
    await rm(directory, { recursive: true });
  }
});
