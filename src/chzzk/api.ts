import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export const redirectUri = 'http://127.0.0.1:3100/callback';
const origin = 'https://openapi.chzzk.naver.com';

export async function saveJson(file: string, value: unknown) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file + '.tmp', JSON.stringify(value), { mode: 0o600 });
  await rename(file + '.tmp', file);
}

export async function loadJson<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
}

type App = { channelId: string; clientId: string; clientSecret: string };
type Tokens = { accessToken: string; refreshToken: string; expiresAt: number };
type TokenResponse = { accessToken: string; refreshToken: string; expiresIn: string | number };

export class ApiError extends Error {
  constructor(readonly status: number) {
    super('치지직 API 오류 ' + status);
  }
}

async function request<T>(path: string, options: RequestInit): Promise<T> {
  const response = await fetch(origin + path, { ...options, redirect: 'error', signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new ApiError(response.status);
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (body.code != null && body.code !== 200) throw new ApiError(Number(body.code));
  return body.content as T;
}

export class ChatApi {
  private tokens?: Tokens;
  private renewing: Promise<Tokens> | undefined;
  private pending: { state: string; expires: number } | undefined;

  constructor(readonly app: App, private readonly file: string) {}

  async restore(): Promise<boolean> {
    const saved = await loadJson<Tokens & { channelId: string; clientId: string }>(this.file);
    if (!saved || saved.channelId !== this.app.channelId || saved.clientId !== this.app.clientId ||
        !saved.accessToken || !saved.refreshToken || !Number.isFinite(saved.expiresAt)) return false;
    this.tokens = saved;
    return true;
  }

  loginUrl() {
    const state = randomBytes(32).toString('base64url');
    this.pending = { state, expires: Date.now() + 600_000 };
    const query = new URLSearchParams({ clientId: this.app.clientId, redirectUri, state });
    return 'https://chzzk.naver.com/account-interlock?' + query;
  }

  async authorize(query: URLSearchParams): Promise<boolean> {
    const pending = this.pending;
    if (!pending || pending.state !== query.get('state') || pending.expires <= Date.now()) return false;
    this.pending = undefined;
    const code = query.get('code');
    if (!code || query.has('error')) return false;
    const tokens = await this.exchange({ grantType: 'authorization_code', code, state: pending.state });
    const account = await request<{ channelId: string }>('/open/v1/users/me', {
      headers: { Authorization: 'Bearer ' + tokens.accessToken },
    });
    if (account?.channelId !== this.app.channelId) return false;
    await this.persist(tokens);
    return true;
  }

  private async exchange(fields: Record<string, string>): Promise<Tokens> {
    const { clientId, clientSecret } = this.app;
    const result = await request<TokenResponse>('/auth/v1/token', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, clientSecret, ...fields }),
    });
    const lifetime = Number(result?.expiresIn);
    if (!result?.accessToken || !result.refreshToken || !Number.isFinite(lifetime) || lifetime <= 0) {
      throw new Error('방송인 인증 응답을 확인해 주세요.');
    }
    return { accessToken: result.accessToken, refreshToken: result.refreshToken, expiresAt: Date.now() + lifetime * 1000 };
  }

  private async persist(tokens: Tokens) {
    const { channelId, clientId } = this.app;
    await saveJson(this.file, { ...tokens, channelId, clientId });
    this.tokens = tokens;
    return tokens;
  }

  private async renew() {
    if (!this.tokens) throw new ApiError(401);
    // A refresh token can only be used once, even during a reconnect.
    this.renewing ??= this.exchange({ grantType: 'refresh_token', refreshToken: this.tokens.refreshToken })
      .then((tokens) => this.persist(tokens)).finally(() => { this.renewing = undefined; });
    return this.renewing;
  }

  private async call<T>(path: string, method: string, body?: string): Promise<T> {
    if (!this.tokens) throw new ApiError(401);
    const tokens = this.tokens.expiresAt <= Date.now() + 60_000 ? await this.renew() : this.tokens;
    const execute = (token: string) => request<T>(path, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      ...(body ? { body } : {}),
    });
    try {
      return await execute(tokens.accessToken);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      if (this.tokens === tokens) await this.renew();
      return execute(this.tokens.accessToken);
    }
  }

  async session() {
    return (await this.call<{ url: string }>('/open/v1/sessions/auth', 'GET')).url;
  }

  async subscribe(sessionKey: string) {
    await this.call('/open/v1/sessions/events/subscribe/chat?' + new URLSearchParams({ sessionKey }), 'POST');
  }

  async send(text: string) {
    const message = text.length <= 100 ? text : text.slice(0, 99).replace(/[\uD800-\uDBFF]$/, '') + '…';
    await this.call('/open/v1/chats/send', 'POST', JSON.stringify({ message }));
  }
}
