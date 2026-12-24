import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, accessSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parse } from 'dotenv';

const caddy = resolve('tools/caddy.exe');
const bot = resolve('src/index.ts');

// Check the actual listeners, including instances started manually before this launcher.
function runningServices(ip) {
  const script = String.raw`
    $ErrorActionPreference = 'Stop'
    $ports = Get-NetTCPConnection -State Listen | Where-Object {
      ($_.LocalPort -in 80,443 -and $_.LocalAddress -in '0.0.0.0','::',$env:BOT_LAN_IP) -or
      ($_.LocalPort -eq 3000 -and $_.LocalAddress -in '0.0.0.0','::','127.0.0.1')
    }
    foreach ($port in $ports) {
      $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($port.OwningProcess)"
      if ($port.LocalPort -eq 3000 -and $port.LocalAddress -eq '127.0.0.1' -and
          $p.Name -eq 'node.exe' -and $p.CommandLine -match [regex]::Escape("$PWD\") -and
          $p.CommandLine -match '(src[\\/]index\.ts|dist[\\/]index\.js)("|\s|$)') {
        'bot'
      } elseif ($port.LocalAddress -eq $env:BOT_LAN_IP -and $p.ExecutablePath -eq "$PWD\tools\caddy.exe") {
        "caddy$($port.LocalPort)"
      } else {
        "busy$($port.LocalPort)"
      }
    }`;
  const result = execFileSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { env: { ...process.env, BOT_LAN_IP: ip }, encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const active = new Set(result.trim().split(/\s+/));
  for (const item of active) {
    if (item.startsWith('busy')) throw new Error(`${item.slice(4)}번 포트를 다른 프로그램이 사용 중입니다.`);
  }
  if (active.has('caddy80') !== active.has('caddy443')) {
    throw new Error('Caddy가 80과 443 중 한 포트에서만 실행 중입니다. 설정을 확인하세요.');
  }
  return { caddy: active.has('caddy443'), bot: active.has('bot') };
}

function launch(label, program, args, env = process.env) {
  console.log(`[${label}] 시작합니다.`);
  const child = spawn(program, args, { env, stdio: 'inherit' });
  child.on('error', error => {
    console.error(`[${label}] 실행 실패: ${error.message}`);
    process.exitCode = 1;
  });
  child.on('exit', code => {
    console.log(`[${label}] 종료되었습니다.`);
    if (code) process.exitCode = 1;
  });
}

async function main() {
  const config = parse(readFileSync('.env'));
  const ip = config.BOT_LAN_IP;
  if (!ip) throw new Error('.env에 BOT_LAN_IP를 설정하세요.');
  for (const file of [caddy, 'Caddyfile', bot]) accessSync(file);
  import.meta.resolve('tsx');
  // A reboot can leave the Ethernet adapter waiting for DHCP.
  for (let i = 0; !Object.values(networkInterfaces()).flat().some(n => n.address === ip && !n.internal); i++) {
    if (!i) console.log('이더넷 연결을 기다립니다.');
    if (i >= 15) throw new Error(`이 PC에 ${ip} 주소가 없습니다. BOT_LAN_IP와 공유기 포트포워딩을 확인하세요.`);
    await wait(2000);
  }
  const active = runningServices(ip);
  if (active.caddy) console.log('[Caddy] 이미 실행 중입니다.');
  if (active.bot) console.log('[Discord] 이미 실행 중입니다.');
  if (active.caddy && active.bot) return;
  console.log('이 창에서 실행한 프로그램을 유지하려면 창을 열어 두세요.');
  if (!active.caddy) launch('Caddy', caddy, ['run', '--config', 'Caddyfile'], { ...process.env, BOT_LAN_IP: ip });
  if (!active.bot) launch('Discord', process.execPath, ['--import', 'tsx', bot]);
}

main().catch(error => {
  console.error(`실행 실패: ${error.message}`);
  process.exitCode = 1;
});
