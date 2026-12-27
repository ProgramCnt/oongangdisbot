import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LinkStore } from '../src/linking/store.js';
import { ChatApi, redirectUri } from '../src/chzzk/api.js';
import { chatGuildId, discordLookup, guidance, type Membership } from '../src/chzzk/discord.js';
import { Participation } from '../src/chzzk/participation.js';
import { dispatcher, listen, socketAddress } from '../src/chzzk/session.js';

async function folder(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'chzzk-chat-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const msg = (content: string, id = 'owner', nickname = id) => ({
  channelId: 'owner', senderChannelId: id, profile: { nickname }, content, messageTime: Date.now(),
});
const gid = '1234567890123456789';
const panel = 'https://discord.com/channels/' + gid + '/1234567890123456789/1234567890123456789';
const app = { channelId: 'owner', clientId: 'test', clientSecret: 'test-secret' };
const linked = async (): Promise<Membership> => ({ status: 'linked', nickname: '서버별명' });

test('시참 전용 서버에서만 연동을 조회하고 미인증자에게 가입과 인증 패널을 안내한다', async t => {
  const other = '2234567890123456789';
  assert.equal(chatGuildId({ GUILD_ID: other, CHZZK_CHAT_GUILD_ID: ' ' }), other);
  const env = { GUILD_ID: other, CHZZK_CHAT_GUILD_ID: ' ' + gid + ' ' };
  const selected = chatGuildId(env)!;
  assert.equal(selected, gid);
  const dir = await folder(t);
  const store = new LinkStore(join(dir, 'links.json'));
  await store.set(other, 'user', 'viewer');
  const invite = 'https://discord.gg/test-invite';
  const guide = guidance(selected, panel, invite, '역할지급');
  const q = new Participation('owner', join(dir, 'queue.json'), discordLookup(selected, 'fake', store), guide);
  const lines = (await q.handle(msg('!연동', 'viewer')))!.split('\n');
  assert.match(lines[0]!, /#역할지급에서 .*치지직 로그인으로 연동하기/);
  assert.deepEqual(lines.slice(1), ['디스코드 서버 가입 → ' + invite, '연동 ' + panel]);
  assert.ok(lines.every(line => ('[시참] ' + line).length <= 100));
  assert.throws(() => guidance(selected, panel.replace(gid, other)));
});

test('연동 전에는 패널로 안내하고 재신청 시 채팅 작성자의 계정으로만 접수한다', async t => {
  let state: Membership = { status: 'unlinked' };
  const logs: string[] = [];
  const queue = new Participation('owner', join(await folder(t), 'queue.json'), async id => {
    assert.equal(id, 'viewer');
    return state;
  }, guidance(gid, panel), line => logs.push(line));
  const viewer = (command: string) => msg(command, 'viewer', '치지직이름');
  assert.equal(await queue.handle(viewer('!시참열기')), undefined);
  assert.equal(await queue.handle({ ...msg('!시참열기'), channelId: 'other' }), undefined);
  assert.match((await queue.handle(viewer('!시참')))!, /접수 시간/);
  await queue.handle(msg('!시참열기'));
  for (const cmd of ['!닉네임', '!시참', '!연동']) {
    const answer = (await queue.handle(viewer(cmd)))!;
    assert.match(answer, /치지직이름.*연동 후/);
    assert.ok(answer.endsWith(panel));
    assert.ok(answer.split('\n').every(line => line.length + 5 <= 100));
  }
  assert.match((await queue.handle(msg('!시참목록')))!, /없습니다/);
  state = { status: 'ambiguous' };
  assert.match((await queue.handle(viewer('!시참')))!, /중복 연동/);
  state = { status: 'unavailable' };
  assert.match((await queue.handle(viewer('!시참')))!, /조회에 실패/);
  state = { status: 'missing' };
  assert.ok((await queue.handle(viewer('!시참')))!.includes(panel));
  state = await linked();
  const reply = await queue.handle(viewer('!시참 다른사람'));
  assert.match(reply!, /치지직이름.*1번/);
  assert.doesNotMatch(reply!, /서버별명|다른사람/);
  assert.equal(await queue.handle(viewer('!시참조회 1')), undefined);
  assert.equal(logs.length, 0);
  assert.doesNotMatch((await queue.handle(msg('!시참조회 치지직이름')))!, /서버별명/);
  assert.match(logs[0]!, /치지직이름.*서버별명/);
  assert.match((await queue.handle(msg('!닉네임', 'viewer', '새이름')))!, /새이름.*확인/);
  assert.match((await queue.handle(msg('!시참목록')))!, /새이름/);
});

test('미연동자와 탈퇴자에게 가입 링크와 연동 링크를 순서대로 안내하고 연동 후에만 접수한다', async t => {
  const invite = 'https://discord.com/invite/' + 'a'.repeat(50);
  const channel = panel.slice(0, panel.lastIndexOf('/'));
  let state: Membership = { status: 'unlinked' };
  const queue = new Participation('owner', join(await folder(t), 'queue.json'),
    async () => state, guidance(gid, channel, invite, '출입문'));
  await queue.handle(msg('!시참열기'));
  for (const status of ['unlinked', 'missing'] as const) {
    state = { status };
    for (const cmd of ['!시참', '!연동', '!닉네임']) {
      const lines = (await queue.handle(msg(cmd, 'viewer')))!.split('\n');
      assert.match(lines[0]!, /#출입문에서 \/치지직연동 실행 후 !시참/);
      assert.deepEqual(lines.slice(1), ['디스코드 서버 가입 → ' + invite, '연동 ' + channel]);
      assert.ok(lines.every(line => ('[시참] ' + line).length <= 100));
    }
    assert.match((await queue.handle(msg('!시참목록')))!, /없습니다/);
  }
  state = await linked();
  const reply = await queue.handle(msg('!시참', 'viewer'));
  assert.match(reply!, /대기 1번/);
  assert.doesNotMatch(reply!, /https:/);
});

test('선착순, 중복 방지, 취소, 마감 후 선정, 재시작과 종료 확인', async t => {
  const file = join(await folder(t), 'queue.json');
  const q = new Participation('owner', file, linked, guidance(gid));
  await q.handle(msg('!시참열기'));
  const results = await Promise.all(['one', 'two', 'one', 'three'].map(id => q.handle(msg('!시참', id))));
  assert.match(results[0]!, /1번/);
  assert.match(results[1]!, /2번/);
  assert.match(results[2]!, /이미 대기 1번/);
  assert.match(results[3]!, /3번/);
  await q.handle(msg('!시참취소', 'one'));
  assert.match((await q.handle(msg('!순번', 'two')))!, /1번/);
  await q.handle(msg('!시참마감'));
  assert.match((await q.handle(msg('!시참', 'four')))!, /접수 시간/);
  assert.equal(await q.handle(msg('!다음', 'two', 'owner')), undefined);
  assert.match((await q.handle(msg('!다음')))!, /two/);
  const restored = new Participation('owner', file, linked, guidance(gid));
  await restored.load();
  assert.match((await restored.handle(msg('!순번', 'two')))!, /참가 중/);
  assert.match((await restored.handle(msg('!시참종료')))!, /확인/);
  assert.match((await restored.handle(msg('!시참목록')))!, /three/);
  await restored.handle(msg('!시참완료'));
  assert.match((await restored.handle(msg('!순번', 'two')))!, /없습니다/);
  await restored.handle(msg('!시참종료 확인'));
  assert.match((await restored.handle(msg('!시참목록')))!, /없습니다/);
});

test('연동 역조회는 선택한 서버로 제한하고 중복 계정과 다른 서버의 패널을 거부한다', async t => {
  const store = new LinkStore(join(await folder(t), 'links.json'));
  await store.set('other', 'user1', 'viewer');
  const lookup = discordLookup(gid, 'fake', store);
  assert.equal((await lookup('viewer')).status, 'unlinked');
  await store.set(gid, 'user2', 'viewer');
  assert.deepEqual(await store.discordUsers(gid, 'viewer'), ['user2']);
  await store.set(gid, 'user3', 'viewer');
  assert.equal((await lookup('viewer')).status, 'ambiguous');
  assert.throws(() => guidance('other', panel));
  assert.throws(() => guidance(gid, panel, 'https://example.org'));
  const channel = panel.slice(0, panel.lastIndexOf('/'));
  const guide = guidance(gid, channel, undefined, '출입문');
  const q = new Participation('owner', join(await folder(t), 'queue.json'), lookup, guide);
  await q.handle(msg('!시참열기'));
  const reply = await q.handle(msg('!시참', 'new'));
  assert.ok(reply?.includes('#출입문에서 /치지직연동 실행 후 !시참'));
  assert.ok(reply?.endsWith(channel));
});

test('방송인 인증은 상태값 재사용과 다른 계정을 차단하고 401 갱신 토큰을 저장한다', async t => {
  const file = join(await folder(t), 'auth.json');
  const api = new ChatApi(app, file);
  let channelId = 'other';
  let refreshes = 0;
  const ok = (content: unknown) => Response.json({ code: 200, content });
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    const auth = (init.headers as Record<string, string>).Authorization;
    if (url.pathname === '/auth/v1/token') {
      const fields = JSON.parse(String(init.body));
      if (fields.grantType === 'refresh_token') {
        refreshes++;
        assert.equal(fields.refreshToken, 'initial');
        return ok({ accessToken: 'next', refreshToken: 'rotated', expiresIn: 86400 });
      }
      return ok({ accessToken: 'first', refreshToken: 'initial', expiresIn: '86400' });
    }
    if (url.pathname === '/open/v1/users/me') return ok({ channelId });
    if (auth === 'Bearer first') return new Response(null, { status: 401 });
    assert.equal(auth, 'Bearer next');
    if (url.pathname === '/open/v1/sessions/auth') return ok({ url: 'session' });
    if (url.pathname === '/open/v1/chats/send') {
      const text = JSON.parse(String(init.body)).message;
      assert.ok(text.length <= 100);
      assert.ok(text.isWellFormed());
      return ok({ messageId: 'id' });
    }
    assert.equal(url.pathname, '/open/v1/sessions/events/subscribe/chat');
    assert.equal(url.searchParams.get('sessionKey'), 'a+b');
    return new Response(null, { status: 204 });
  });
  function login() {
    const params = new URL(api.loginUrl()).searchParams;
    assert.equal(params.get('redirectUri'), redirectUri);
    return new URLSearchParams({ state: params.get('state')!, code: 'abc' });
  }
  const first = login();
  assert.equal(await api.authorize(new URLSearchParams('state=bad&code=bad')), false);
  assert.equal(await api.authorize(first), false);
  assert.equal(await api.restore(), false);
  channelId = 'owner';
  const second = login();
  assert.ok(await api.authorize(second));
  assert.equal(await api.authorize(second), false);
  assert.deepEqual(await Promise.all([api.session(), api.session()]), ['session', 'session']);
  const restored = new ChatApi(app, file);
  assert.ok(await restored.restore());
  await restored.subscribe('a+b');
  await restored.send('😀'.repeat(70));
  assert.equal(refreshes, 1);
});

test('치지직 세션의 SYSTEM 구독 확인 후 해당 채널 CHAT만 수신하고 재전송을 무시한다', async t => {
  const destination = new URL(socketAddress('https://ssio.nchat.naver.com:443?auth=a%2Bb'));
  assert.equal(destination.protocol, 'wss:');
  assert.equal(destination.pathname, '/socket.io/');
  assert.equal(destination.searchParams.get('EIO'), '3');
  assert.equal(destination.searchParams.get('auth'), 'a+b');
  const queue = new Participation('owner', join(await folder(t), 'q.json'), linked, guidance(gid));
  const sent: string[] = [];
  const received: Promise<void>[] = [];
  const receive = dispatcher(queue, async text => { sent.push(text); });
  const socket = Object.assign(new EventTarget(), { close() {} });
  let subscription = '';
  const connection = listen(socket as unknown as WebSocket, 'owner', async key => {
    subscription = key;
  }, () => {}, chat => received.push(receive(chat)));
  const emit = (type: string, obj: unknown) => socket.dispatchEvent(new MessageEvent('message', {
    data: '42' + JSON.stringify([type, obj]),
  }));
  emit('SYSTEM', JSON.stringify({ type: 'connected', data: { sessionKey: 'session' } }));
  assert.equal(subscription, 'session');
  const message = msg('!시참열기');
  emit('CHAT', message);
  assert.equal(received.length, 0);
  emit('SYSTEM', { type: 'subscribed', data: { channelId: 'owner', eventType: 'CHAT' } });
  emit('CHAT', { ...message, channelId: 'other' });
  emit('CHAT', JSON.stringify(message));
  emit('CHAT', message);
  await Promise.all(received);
  assert.equal(received.length, 2);
  assert.equal(sent.length, 1);
  assert.match(sent[0]!, /접수를 시작/);
  socket.dispatchEvent(new Event('close'));
  await connection;
});
