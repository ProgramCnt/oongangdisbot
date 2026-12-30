import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'dotenv';

const sensitiveFile = /(^|\/)(?:\.env(?!\.example$)(?:\..*)?|data\/.*|auth\.json|.*\.(?:pem|key|pfx|p12|bundle|log))$/i;
const credential = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|AIza|npm_|sk-proj-)[\w-]{20,}|(?:mfa\.[\w-]{40,}|[\w-]{22,30}\.[\w-]{6}\.[\w-]{25,})|discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+/i;
const assignment = /(?:client[_-]?secret|api[_-]?key|(?:access|refresh|discord)[_-]?token|password)["']?\s*[:=]\s*["'\x60][^\s"'$\x60]{12,}["'\x60]/i;

const envAssignment = /^\s*(?:export\s+)?\w*(?:TOKEN|SECRET|API_KEY|PASSWORD)\s*=\s*[\w+./-]{12,}\s*(?:#.*)?$/m;

export function privateValues(env) {
  const fields = Object.entries(env).filter(([key]) => /(?:TOKEN|SECRET|API_KEY|_ID|_URL|LAN_IP)$/.test(key));
  const host = URL.parse(env.CHZZK_REDIRECT_URI ?? '')?.hostname;
  const values = fields.map(([, value]) => value);
  if (host && !['localhost', '127.0.0.1', '[::1]', 'example.com'].includes(host) && !host.endsWith('.example.com')) {
    values.push(host);
  }
  return values.filter(value => value.length >= 8);
}

export function problem(path, content, values) {
  if (sensitiveFile.test(path)) return '비공개 파일';
  if (values.some(value => content.includes(value) || path.includes(value))) return '로컬 운영 설정';
  if (credential.test(content) || assignment.test(content) || envAssignment.test(content)) return '인증 정보 형식';
  if (/(?:^|\/)\.env\.example$/i.test(path)) {
    const env = parse(content);
    if (Object.keys(env).some(key => env[key] && !['LINK_HOST', 'LINK_PORT', 'NOTIFICATION_POLL_INTERVAL_MS'].includes(key))) {
      return '예시 파일에 입력된 설정값';
    }
  }
}

function check() {
  let values = [];
  try {
    values = privateValues(parse(readFileSync('.env')));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  // Inspect the index, including partially staged files. Never print matching text.
  const git = (args, input) => execFileSync('git', args, { input, maxBuffer: 32 * 1024 * 1024 });
  const paths = git(['ls-files', '--stage', '-z']).toString().split('\0').filter(Boolean);
  if (!paths.length) return;
  const ids = paths.map(entry => entry.split(' ')[1]);
  const batch = git(['cat-file', '--batch'], ids.join('\n') + '\n');
  let offset = 0;
  for (const entry of paths) {
    const end = batch.indexOf(10, offset);
    const [, type, size] = batch.toString('ascii', offset, end).split(' ');
    if (type !== 'blob') throw new Error('Git object');
    offset = end + 1;
    const path = entry.slice(entry.indexOf('\t') + 1);
    const reason = problem(path, batch.toString('utf8', offset, offset + Number(size)), values);
    offset += Number(size) + 1;
    if (reason) {
      const safePath = values.some(value => path.includes(value)) ? '[경로 숨김]' : path;
      console.error('[공개 전 검사]', reason, safePath);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    check();
  } catch {
    console.error('Git 인덱스 검사에 실패했습니다. Git 상태와 파일 크기, npm 의존성을 확인하세요.');
    process.exitCode = 1;
  }
}
