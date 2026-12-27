import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { startServices } from '../tools/start-bot.mjs';

const ip = '192.0.2.1';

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
    startServices(ip, listeners, (label: string, program: string, args: string[], env?: NodeJS.ProcessEnv) => {
      started.push(label);
      if (label === 'Caddy') {
        assert.equal(program, resolve('tools/caddy.exe'));
        assert.deepEqual(args, ['run', '--config', 'Caddyfile']);
        assert.equal(env?.BOT_LAN_IP, ip);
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
    assert.throws(() => startServices(ip, 'busy' + port, run), new RegExp(port + '번 포트'));
  }
  for (const listener of ['caddy80', 'caddy443']) {
    assert.throws(() => startServices(ip, listener, run), /80과 443/);
  }
});
