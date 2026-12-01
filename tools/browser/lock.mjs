// 시험 브라우저 잠금: 여러 세션(작업 폴더·워크트리)이 같은 시험 브라우저를 동시에 쓰지 않게 한다.
// 시험 프로필의 Tampermonkey에는 스크립트마다 하나만 설치되므로(이름이 같아 덮어씀), 다른 세션이 설치하면
// 내 시험이 그 세션의 코드(그 세션의 시험 서버 포트)로 돌아간다. 그래서 브라우저마다 잠금을 하나 둔다.
//
// - 잠금 파일: <프로필 폴더>/locks/<chrome|firefox>.json  { owner: 작업 폴더 경로, at: 마지막으로 쓴 시각 }
// - withBrowser(profiles.mjs)가 붙을 때 잡고 시각을 갱신한다. 다른 작업 폴더가 잡고 있으면 오류를 낸다.
// - 잡은 쪽이 살아 있는 동안은 남이 가져가지 못한다: 그 작업 폴더의 시험 서버(dev:test)가 떠 있거나,
//   마지막으로 쓴 지 STALE_MS가 지나지 않았을 때. 둘 다 아니면 버려진 잠금으로 보고 가져간다.
// - 풀기: `pnpm dev:test:stop`(이 작업 폴더가 잡은 잠금을 모두 푼다), `pnpm browser:stop`(닫은 브라우저의 잠금)
// - 억지로 가져가려면 AHA_LOCK_STEAL=1 (잡은 세션이 끝난 것을 확인했을 때만)
//
// 설치 기록: <프로필 폴더>/locks/<브라우저>.installed.json  { scripts: { <스크립트 id>: { owner, port, at } } }
// browser:install이 성공하면 설치한 스크립트마다 적는다. 저장소가 나뉘어 있어 스크립트마다 설치한 작업 폴더가 다를 수 있다.
// 잠금을 잡을 때, 이 작업 폴더가 시험 서버로 띄우는 스크립트 중 다른 작업 폴더가 설치한 것이 있으면 다시 설치하라고 알린다.
//
// Stop 훅(turn-end.mjs)도 이 파일을 쓰므로 puppeteer를 불러오지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { activeScripts } from '../scripts.mjs';

/** 프로필 폴더 (profiles.mjs의 ROOT와 같다. 순환 import를 피하려고 여기서도 계산한다) */
const PROFILES = process.env.AHA_PROFILES ?? path.join(os.homedir(), '.browser-test-profiles', 'arcaholoassistant');
const LOCK_DIR = path.join(PROFILES, 'locks');
/** 이 파일이 있는 작업 폴더 (저장소 루트) */
export const SELF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** 시험 서버 없이 이만큼 쓰지 않으면 버려진 잠금으로 본다 */
const STALE_MS = 30 * 60 * 1000;

/** @typedef {'chrome' | 'firefox'} BrowserName */

const lockFile = (/** @type {BrowserName} */ name) => path.join(LOCK_DIR, `${name}.json`);
const installedFile = (/** @type {BrowserName} */ name) => path.join(LOCK_DIR, `${name}.installed.json`);

/** 경로 비교용 (Windows는 대소문자·구분자가 섞일 수 있다) @param {string} p */
const norm = (p) => path.resolve(p).toLowerCase();
export const isSelf = (/** @type {string} */ p) => norm(p) === norm(SELF);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

/** 작업 폴더의 시험 서버가 떠 있는지 (tools/dev-test.mjs가 적는 상태 파일) @param {string} root */
function devServerAlive(root) {
  const s = readJson(path.join(root, 'node_modules', '.cache', 'aha-dev-test.json'));
  if (!s?.pid) return false;
  try {
    process.kill(s.pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * 지금 잠금을 잡고 있는 쪽. 없거나 버려졌으면 null
 * @param {BrowserName} name
 * @returns {{ owner: string, at: number, self: boolean } | null}
 */
export function lockHolder(name) {
  const l = readJson(lockFile(name));
  if (!l?.owner) return null;
  const self = isSelf(l.owner);
  const live = fs.existsSync(l.owner) && (devServerAlive(l.owner) || Date.now() - l.at < STALE_MS);
  return live || self ? { owner: l.owner, at: l.at, self } : null;
}

const ago = (at) => `${Math.round((Date.now() - at) / 60000)}분 전`;

/**
 * 잠금을 잡는다(이미 잡았으면 시각만 갱신). 다른 작업 폴더가 잡고 있으면 오류.
 * 다른 작업 폴더가 설치한 스크립트가 남아 있으면 알린다.
 * @param {BrowserName} name
 */
export function acquireLock(name) {
  const h = lockHolder(name);
  if (h && !h.self) {
    if (process.env.AHA_LOCK_STEAL === '1') {
      console.log(`[lock] ${name}: ${h.owner}의 잠금을 가져옴 (AHA_LOCK_STEAL)`);
    } else {
      throw new Error(
        `시험 ${name}을(를) 다른 작업 폴더가 쓰는 중: ${h.owner} (마지막 사용 ${ago(h.at)}). ` +
          '그 세션이 끝날 때까지 기다리거나 다른 브라우저(--firefox / 기본 Chrome)를 쓴다. ' +
          '그 세션이 끝난 것을 확인했으면 AHA_LOCK_STEAL=1로 가져온다',
      );
    }
  }
  writeJson(lockFile(name), { owner: SELF, at: Date.now() });
  const installed = readJson(installedFile(name))?.scripts ?? {};
  const foreign = activeScripts().filter((s) => installed[s.id]?.owner && !isSelf(installed[s.id].owner));
  if (foreign.length) {
    const list = foreign.map((s) => `${s.id}(${installed[s.id].owner}, 포트 ${installed[s.id].port})`).join(', ');
    console.log(`[lock] ${name}에 설치된 스크립트 중 다른 작업 폴더의 것: ${list}. \`pnpm browser:install\`로 이 작업 폴더의 것을 다시 설치한다`);
  }
}

/** 이 작업 폴더가 잡은 잠금이면 푼다 @param {BrowserName} name */
export function releaseLock(name) {
  const l = readJson(lockFile(name));
  if (l?.owner && isSelf(l.owner)) fs.rmSync(lockFile(name), { force: true });
}

/** 이 작업 폴더가 잡은 잠금을 모두 푼다 */
export function releaseOwnLocks() {
  for (const name of /** @type {BrowserName[]} */ (['chrome', 'firefox'])) releaseLock(name);
}

/**
 * 브라우저를 닫아도 되는지. 다른 작업 폴더가 잡고 있으면 이유를 출력하고 false (force면 true)
 * @param {BrowserName} name
 * @param {boolean} [force]
 */
export function mayStop(name, force = false) {
  const h = lockHolder(name);
  if (!h || h.self || force) return true;
  console.log(`${name}: 다른 작업 폴더가 쓰는 중이라 닫지 않음 (${h.owner}, 마지막 사용 ${ago(h.at)}). 억지로 닫으려면 --force`);
  return false;
}

/** 브라우저를 닫은 뒤: 잠금과 설치 기록을 지운다 (설치 기록은 프로필에 남지만 누구 것인지는 다음 설치 때 다시 적는다) */
export function afterStop(/** @type {BrowserName} */ name) {
  fs.rmSync(lockFile(name), { force: true });
}

/** browser:install이 설치한 스크립트를 적는다 (다른 스크립트의 기록은 둔다) @param {BrowserName} name @param {Record<string, number>} ports 스크립트 id → 포트 */
export function recordInstall(name, ports) {
  const scripts = readJson(installedFile(name))?.scripts ?? {};
  for (const [id, port] of Object.entries(ports)) scripts[id] = { owner: SELF, port, at: Date.now() };
  writeJson(installedFile(name), { scripts });
}

/** 상태 출력용 한 줄 @param {BrowserName} name */
export function describeLock(name) {
  const h = lockHolder(name);
  if (!h) return '잠금: 없음';
  return `잠금: ${h.self ? '이 작업 폴더' : h.owner} (마지막 사용 ${ago(h.at)})`;
}
