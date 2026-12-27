import 'dotenv/config';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { ApiError, ChatApi, redirectUri } from './api.js';
import { Participation } from './participation.js';
import { chatGuildId, discordLookup, guidance } from './discord.js';
import { runChat } from './session.js';

async function main() {
  const env = process.env;
  const clientId = env.CHZZK_CHAT_CLIENT_ID?.trim() || env.CHZZK_CLIENT_ID?.trim();
  const clientSecret = env.CHZZK_CHAT_CLIENT_SECRET?.trim() || env.CHZZK_CLIENT_SECRET?.trim();
  const channelId = env.CHZZK_CHANNEL_ID?.trim();
  if (!clientId || !clientSecret || !channelId || !/^[a-z0-9_-]+$/i.test(channelId) ||
    Boolean(env.CHZZK_CHAT_CLIENT_ID?.trim()) !== Boolean(env.CHZZK_CHAT_CLIENT_SECRET?.trim())) {
    console.error('[시참] 방송 채널 ID와 앱의 Client ID, Client Secret 설정을 확인하세요.');
    process.exitCode = 1;
    return;
  }
  const dir = resolve('data', 'chat', channelId);
  const api = new ChatApi({ clientId, clientSecret, channelId }, resolve(dir, 'auth.json'));
  const guildId = chatGuildId(env);
  if (!guildId || !/^\d{17,20}$/.test(guildId) || !env.DISCORD_TOKEN?.trim()) {
    console.error('[시참] CHZZK_CHAT_GUILD_ID 또는 GUILD_ID와 DISCORD_TOKEN을 확인하세요.');
    process.exitCode = 1;
    return;
  }
  const guide = guidance(guildId, env.CHZZK_CHAT_LINK_URL?.trim(), env.CHZZK_CHAT_INVITE_URL?.trim(),
    env.CHZZK_CHAT_CHANNEL_NAME?.trim());
  const queue = new Participation(channelId, resolve(dir, 'queue-' + guildId + '.json'), discordLookup(guildId), guide);
  const url = new URL(redirectUri);
  const authorized = Promise.withResolvers<void>();
  let loggingIn = false;

  // Keep the loopback port reserved for the process lifetime to prevent duplicate bots.
  const local = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const incoming = URL.parse(req.url ?? '/', url);
    if (req.method !== 'GET' || req.headers.host !== url.host || incoming?.origin !== url.origin ||
        incoming.pathname !== url.pathname || !loggingIn) {
      res.writeHead(404).end('진행 중인 시참 봇 인증이 없습니다.');
      return;
    }
    try {
      if (await api.authorize(incoming.searchParams)) {
        loggingIn = false;
        res.end('방송인 인증을 완료했습니다. 시참 봇 창에서 채팅 연결을 확인하세요.');
        authorized.resolve();
        return;
      }
    } catch {
      console.warn('[시참] 인증 실패. 앱 권한과 리디렉션 URL을 확인하세요.');
    }
    res.writeHead(400).end('인증 취소, 만료 또는 방송 계정 불일치입니다. 시참 봇을 다시 실행하세요.');
  });
  local.listen(Number(url.port), url.hostname);
  try {
    await once(local, 'listening');
    await queue.load();
    if (process.argv.includes('--login') || !(await api.restore())) {
      loggingIn = true;
      console.log('[시참] 아래 10분짜리 링크를 이 PC에서 방송인 계정으로 열어 주세요. 링크와 콘솔을 방송에 노출하지 마세요.');
      console.log(api.loginUrl());
      const expiry = setTimeout(() => authorized.reject(new ApiError(401)), 600_000);
      try { await authorized.promise; } finally { clearTimeout(expiry); }
    }
    await runChat(api, queue);
  } finally {
    local.close();
  }
}

main().catch((error: unknown) => {
  if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    console.error('[시참] 3100번 포트를 이미 사용 중입니다. 시참 봇이 실행 중인지 확인하세요.');
  } else if (error instanceof ApiError) {
    console.error('[시참] 인증 또는 구독 오류', error.status, '앱 권한 확인 후 npm run chat -- --login 으로 재인증하세요.');
  } else {
    console.error('[시참] 실행 실패. 패널 주소, 초대 링크, data/chat 폴더의 명단과 인증 파일을 확인하세요.');
  }
  process.exitCode = 1;
});
