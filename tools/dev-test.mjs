// 자동화 테스트용 개발 서버. tools/scripts.mjs의 스크립트(이 저장소의 아카커맨드·테스트 클라이언트, 적어 둔 다른 저장소의 것)의 개발 서버를 저마다 빈 포트에 띄운다.
// 사용자가 직접 띄우는 `pnpm dev`의 포트(scripts.mjs의 USER_PORTS)는 쓰지 않고, 3201부터 빈 포트를 고른다.
//   node tools/dev-test.mjs [start]   서버를 띄우고 끝날 때까지 붙어 있는다 (하나가 끝나면 모두 내린다)
//   node tools/dev-test.mjs status    이 작업 폴더의 테스트용 서버 포트·PID
//   node tools/dev-test.mjs stop      이 작업 폴더의 테스트용 서버를 끈다
// stop은 이 작업 폴더가 잡은 테스트 브라우저 락(tools/browser/lock.mjs)도 푼다.
// 띄운 포트는 node_modules/.cache/aha-dev-test.json에 { pid, ports: { <스크립트 id>: 포트 } }로 적어 두고(띄운 순서대로),
// 테스트 도구(tools/browser/profiles.mjs의 devPorts)가 읽는다. pid는 서버들을 띄운 이 프로세스다.
// 작업 폴더(워크트리)마다 따로 적으므로 여러 세션이 함께 테스트해도 서로의 서버를 쓰지 않는다.
// 포트를 정해 쓰려면 AHA_DEV_PORT 환경 변수를 준다: 그 포트부터 스크립트 순서대로 하나씩 쓴다 (사용자 포트와 겹치면 받지 않는다).
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { USER_PORTS, activeScripts, missingSiblings } from './scripts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STATE_FILE = path.join(ROOT, 'node_modules', '.cache', 'aha-dev-test.json');
/** stop이 떠 있는 서버에 내려 달라고 남기는 요청 파일 */
const STOP_FILE = path.join(ROOT, 'node_modules', '.cache', 'aha-dev-test.stop');

const FIRST_PORT = 3201;
const LAST_PORT = 3299;

/** 포트가 비었는지 (127.0.0.1에서 잠깐 열어 본다) @param {number} port */
function isFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}

/** @param {number} pid */
function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** 이 작업 폴더에서 떠 있는 테스트용 서버 @returns {{ pid: number, ports: Record<string, number> } | null} */
export function readState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return s?.ports && isAlive(s.pid) ? s : null;
  } catch {
    return null;
  }
}

/** 스크립트마다 포트를 고른다 @param {{ id: string }[]} SCRIPTS @returns {Promise<Record<string, number>>} */
async function pickPorts(SCRIPTS) {
  const fixed = Number(process.env.AHA_DEV_PORT);
  /** @type {Record<string, number>} */
  const ports = {};
  if (fixed) {
    SCRIPTS.forEach((s, i) => (ports[s.id] = fixed + i));
    const clash = Object.values(ports).find((p) => USER_PORTS.includes(p));
    if (clash) throw new Error(`${clash}은 사용자용 개발 서버 포트라 테스트에 쓰지 않는다 (AHA_DEV_PORT=${fixed})`);
    return ports;
  }
  let p = FIRST_PORT;
  for (const s of SCRIPTS) {
    while (p <= LAST_PORT && (USER_PORTS.includes(p) || !(await isFree(p)))) p++;
    if (p > LAST_PORT) throw new Error(`${FIRST_PORT}~${LAST_PORT}에 빈 포트가 모자란다`);
    ports[s.id] = p++;
  }
  return ports;
}

/** 자식 출력의 줄마다 이름을 붙여 내보낸다 @param {NodeJS.ReadableStream} stream @param {string} tag */
function prefixLines(stream, tag) {
  let rest = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    const lines = (rest + chunk).split(/\r?\n/);
    rest = lines.pop() ?? '';
    for (const line of lines) process.stdout.write(`${tag} ${line}\n`);
  });
  stream.on('end', () => rest && process.stdout.write(`${tag} ${rest}\n`));
}

async function start() {
  const running = readState();
  if (running) {
    console.log(`이미 떠 있음: ${describe(running.ports)} (PID ${running.pid})`);
    return;
  }
  const SCRIPTS = activeScripts();
  for (const s of missingSiblings()) console.log(`${s.name}(${s.id})는 띄우지 않음: tools/siblings.local.json에 적은 폴더(${s.dir})가 없다`);
  const ports = await pickPorts(SCRIPTS);
  // 의존성 캐시를 사용자 서버(node_modules/.vite)와 나눈다 (각 패키지 vite.config.js의 cacheDir, 패키지 폴더 기준)
  const env = { ...process.env, AHA_VITE_CACHE_DIR: 'node_modules/.vite-test' };
  /** @type {import('node:child_process').ChildProcess[]} */
  const children = [];
  let stopping = false;
  // 서버 하나가 저절로 끝나 모두 내린 경우의 종료 코드. stop·Ctrl+C로 내리면 0으로 끝난다
  let failCode = 0;
  const stopAll = () => {
    stopping = true;
    for (const c of children) {
      if (c.exitCode !== null || c.signalCode !== null) continue;
      // Windows는 vite가 띄운 자식(esbuild)까지 끝내도록 트리째 내린다
      if (process.platform === 'win32' && c.pid) {
        try {
          execFileSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
        } catch {
          c.kill();
        }
      } else c.kill();
    }
  };
  for (const s of SCRIPTS) {
    const cwd = s.dir;
    const vite = path.join(cwd, 'node_modules', 'vite', 'bin', 'vite.js');
    const args = [vite, ...(s.config ? ['--config', s.config] : []), '--port', String(ports[s.id]), '--strictPort'];
    const child = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    prefixLines(child.stdout, `[${s.id}]`);
    prefixLines(child.stderr, `[${s.id}]`);
    child.on('exit', (code) => {
      if (!stopping) {
        console.log(`[${s.id}] 끝남 (코드 ${code}) → 나머지도 내린다`);
        failCode = code || 1;
      }
      stopAll();
      if (children.every((c) => c.exitCode !== null || c.signalCode !== null)) {
        const st = readState();
        if (!st || st.pid === process.pid) fs.rmSync(STATE_FILE, { force: true });
        fs.rmSync(STOP_FILE, { force: true });
        process.exit(failCode);
      }
    });
    children.push(child);
  }
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify({ pid: process.pid, ports }));
  console.log(`테스트용 개발 서버: ${describe(ports)} (PID ${process.pid})`);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, stopAll);
  // stop이 남긴 요청 파일을 보면 스스로 내린다 (밖에서 강제로 끝내면 종료 코드가 1이 되어 실패로 보인다)
  fs.rmSync(STOP_FILE, { force: true });
  setInterval(() => {
    if (!stopping && fs.existsSync(STOP_FILE)) {
      console.log('끄기 요청을 받아 내린다');
      stopAll();
    }
  }, 300).unref();
}

/** @param {Record<string, number>} ports */
const describe = (ports) => Object.entries(ports).map(([id, p]) => `${id} ${p}`).join(', ');

async function stop() {
  const s = readState();
  if (!s) {
    fs.rmSync(STATE_FILE, { force: true });
    fs.rmSync(STOP_FILE, { force: true });
    console.log('꺼져 있음');
    return;
  }
  // 요청 파일을 남겨 서버 프로세스가 스스로 내리고 종료 코드 0으로 끝나게 한다
  fs.writeFileSync(STOP_FILE, String(Date.now()));
  const deadline = Date.now() + 10_000;
  while (isAlive(s.pid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
  if (isAlive(s.pid)) {
    // 응답이 없으면(요청 파일을 모르는 옛 서버 등) 강제로 끝낸다. Windows는 자식(vite)까지 끝내도록 taskkill /T
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(s.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(s.pid);
  }
  fs.rmSync(STATE_FILE, { force: true });
  fs.rmSync(STOP_FILE, { force: true });
  console.log(`끔: ${describe(s.ports)} (PID ${s.pid})`);
}

/** 테스트를 마쳤으므로 이 작업 폴더가 잡은 테스트 브라우저 락도 푼다 (tools/browser/lock.mjs) */
async function releaseBrowserLocks() {
  const { releaseOwnLocks } = await import('./browser/lock.mjs');
  releaseOwnLocks();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2] ?? 'start';
  if (cmd === 'start') await start();
  else if (cmd === 'stop') {
    await stop();
    await releaseBrowserLocks();
  } else if (cmd === 'status') {
    const s = readState();
    console.log(s ? `${describe(s.ports)} (PID ${s.pid})` : '꺼져 있음');
  } else console.log('명령: start | status | stop');
}
