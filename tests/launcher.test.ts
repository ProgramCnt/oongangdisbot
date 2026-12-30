import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { caddySettings, startServices } from '../tools/start-bot.mjs';

const ip = '192.0.2.1';
const config = { BOT_LAN_IP: ip, CHZZK_REDIRECT_URI: 'https://bot.example.com/callback' };
const settings = caddySettings(config);

test('인증 URL에서 Caddy 도메인을 추출하고 한글 주소는 ASCII로 변환한다', () => {
  assert.deepEqual(settings, { ip, domain: 'bot.example.com' });
  const url = 'https://테스트.example.com/callback';
  assert.equal(caddySettings({ ...config, CHZZK_REDIRECT_URI: url }).domain, new URL(url).hostname);
});

test('통합 실행 전에 잘못된 주소와 Caddy 설정에 들어갈 수 없는 값을 거부한다', () => {
  for (const url of ['', 'http://bot.example.com/callback', 'https://bot.example.com:3000/callback',
    'https://127.0.0.1/callback', 'https://*.example.com/callback', 'https://a@bot.example.com/callback',
    'https://bot.example.com/other', config.CHZZK_REDIRECT_URI + '?code=x', config.CHZZK_REDIRECT_URI + '#x']) {
    assert.throws(() => caddySettings({ ...config, CHZZK_REDIRECT_URI: url }), /CHZZK_REDIRECT_URI/);
  }
  assert.throws(() => caddySettings({ ...config, BOT_LAN_IP: 'invalid' }), /BOT_LAN_IP/);
});

test('통합 실행 시 세 프로그램 중 실행되지 않은 것만 시작한다', t => {
  t.mock.method(console, 'log', () => {});
  const cases: [string, string[]][] = [
    ['', ['Caddy', 'Discord', '시참']],
    ['bot', ['Caddy', '시참']],
    ['chat', ['Caddy', 'Discord']],
    ['caddy80 caddy443', ['Discord', '시참']],
    ['bot chat', ['Caddy']],
    ['caddy443 caddy80 bot', ['시참']],
    ['caddy80 caddy443 chat', ['Discord']],
    ['caddy80\r\ncaddy443\r\nbot\r\nchat\r\n', []],
  ];
  for (const [listeners, expected] of cases) {
    const started: string[] = [];
    startServices(settings, listeners, (label: string, program: string, args: string[], env?: NodeJS.ProcessEnv) => {
      started.push(label);
      if (label === 'Caddy') {
        assert.equal(program, resolve('tools/caddy.exe'));
        assert.deepEqual(args, ['run', '--config', 'Caddyfile']);
        assert.equal(env?.BOT_LAN_IP, ip);
        assert.equal(env?.BOT_DOMAIN, 'bot.example.com');
      } else {
        assert.equal(program, process.execPath);
        const entry = label === 'Discord' ? 'src/index.ts' : 'src/chzzk/main.ts';
        assert.deepEqual(args, ['--import', 'tsx', resolve(entry)]);
      }
    });
    assert.deepEqual(started, expected, listeners);
  }
});

test('포트 충돌이나 Caddy의 일부 포트만 감지되면 실행 전에 중단한다', () => {
  const run = () => assert.fail('Unexpected launch');
  for (const port of [80, 443, 3000, 3100]) {
    assert.throws(() => startServices(settings, 'busy' + port, run), new RegExp(port + '번 포트'));
  }
  for (const listener of ['caddy80', 'caddy443']) {
    assert.throws(() => startServices(settings, listener, run), /80과 443/);
  }
});
