import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { Client } from 'discord.js';
import { getLinkConfig } from './config.js';
import { consumeLink } from './state.js';

type ApiResult<T> = { code?: number; content?: T };

async function exchangeCode(config: NonNullable<ReturnType<typeof getLinkConfig>>, code: string, state: string): Promise<string> {
  const response = await fetch('https://openapi.chzzk.naver.com/auth/v1/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grantType: 'authorization_code', clientId: config.clientId, clientSecret: config.clientSecret, code, state }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`치지직 토큰 발급 실패 (HTTP ${response.status})`);
  const body = await response.json() as ApiResult<{ accessToken?: string }>;
  if (body.code !== 200 || !body.content?.accessToken) throw new Error('치지직 토큰 발급 응답이 올바르지 않습니다.');
  return body.content.accessToken;
}

async function getAccountName(token: string): Promise<string> {
  const response = await fetch('https://openapi.chzzk.naver.com/open/v1/users/me', {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`치지직 유저 정보 조회 실패 (HTTP ${response.status})`);
  const body = await response.json() as ApiResult<{ channelId?: string; channelName?: string }>;
  const name = body.content?.channelName;
  if (body.code !== 200 || !body.content?.channelId || !name?.trim() || name.length > 32) {
    throw new Error('치지직 이름이 없거나 Discord 닉네임으로 사용할 수 없습니다.');
  }
  return name;
}

export async function startAccountLinkServer(client: Client): Promise<Server | undefined> {
  const config = getLinkConfig();
  if (!config) {
    console.warn('[LINK] 치지직 연동 설정이 없어 인증 서버를 시작하지 않습니다.');
    return;
  }
  const server = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (request.method !== 'GET' || url.pathname !== config.path) {
      response.writeHead(404).end('찾을 수 없습니다.');
      return;
    }
    const state = url.searchParams.get('state');
    const code = url.searchParams.get('code');
    const link = state ? consumeLink(state) : undefined;
    if (!state || !link || !code) {
      response.writeHead(400).end('인증이 취소되었거나 링크가 만료되었습니다. 디스코드에서 다시 시도해 주세요.');
      return;
    }
    try {
      const token = await exchangeCode(config, code, state);
      const name = await getAccountName(token);
      const guild = await client.guilds.fetch(link.guildId);
      const member = await guild.members.fetch(link.userId);
      if (!member.manageable) throw new Error('봇에 닉네임 변경 권한이 없거나 대상의 역할이 더 높습니다.');
      await member.setNickname(name, '치지직 계정 인증');
      response.writeHead(200).end('치지직 인증과 서버 닉네임 변경이 완료되었습니다. 디스코드로 돌아가 주세요.');
    } catch (error) {
      console.error('[LINK] 치지직 인증 또는 닉네임 변경 실패:', error instanceof Error ? error.message : '알 수 없는 오류');
      response.writeHead(500).end('인증 또는 닉네임 변경에 실패했습니다. 봇 권한과 치지직 설정을 확인하고 다시 시도해 주세요.');
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => resolve());
  });
  console.log(`[LINK] 인증 콜백 서버 시작 (${config.host}:${config.port})`);
  return server;
}
