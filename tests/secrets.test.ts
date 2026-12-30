import assert from 'node:assert/strict';
import test from 'node:test';
import { privateValues, problem } from '../tools/check-secrets.mjs';

test('인증 파일과 개인 키, 값이 들어간 환경변수 예시를 차단한다', () => {
  for (const path of ['.env', '.env.local', 'data/auth.json', 'private.pem', 'backup.bundle']) {
    assert.ok(problem(path, '', []));
  }
  assert.ok(problem('.env.example', 'DISCORD_TOKEN=abc', []));
  assert.equal(problem('.env.example', 'LINK_PORT=3000\nDISCORD_TOKEN=', []), undefined);
});

test('운영 도메인과 로컬 토큰, 별도 키 형식을 감지하고 예시 도메인을 허용한다', () => {
  const token = 'token'.repeat(6);
  const values = privateValues({ CHZZK_REDIRECT_URI: 'https://private.example.org/callback', DISCORD_TOKEN: token });
  for (const text of ['private.example.org', token, 'ghp_' + 'x'.repeat(36), 'clientSecret: "' + 'x'.repeat(20) + '"',
    'DISCORD_TOKEN=' + 'y'.repeat(36), '-----BEGIN ' + 'PRIVATE KEY-----']) {
    assert.ok(problem('sample.ts', text, values));
  }
  assert.equal(problem('README.md', 'https://bot.example.com/callback', values), undefined);
  assert.equal(problem('sample.ts', 'const token = process.env.DISCORD_TOKEN;', values), undefined);
});
