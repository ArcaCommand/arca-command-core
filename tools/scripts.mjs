// 테스트 도구가 다루는 유저스크립트 목록. 저장소마다 이 파일만 다르고 tools/의 나머지는 같다.
//
// - OWN: 이 저장소의 스크립트. 아카커맨드와 테스트 클라이언트 두 판(packages/test-client: A는 모든 기능, B는 여러 스크립트 테스트).
//   dir은 저장소 루트 기준 패키지 폴더(vite.config.js가 있는 곳), config는 그 폴더의 vite 설정 파일(없으면 vite.config.js)
// - 다른 저장소의 스크립트도 함께 테스트하려면 커밋하지 않는 tools/siblings.local.json에 적는다 (상대 경로는 저장소 루트 기준):
//     { "<스크립트 id>": { "dir": "<패키지 폴더>", "name": "<이름>", "log": "[<로그 접두어>]" } }
//   폴더가 없으면 띄우지도 설치하지도 않는다.
//
// id: 스크립트 id(클라이언트 id·시작 지연 장치의 키와 같다), log: 콘솔 로그 접두어 (그 스크립트의 src/platform/log.js).
// 목록 순서가 띄우기·설치 순서다 (아카커맨드가 먼저).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SIBLINGS_FILE = path.join(REPO_ROOT, 'tools', 'siblings.local.json');

/**
 * 테스트 브라우저: 이 저장소 전용 프로필 폴더 이름(~/.browser-test-profiles/<profile>)과 디버그 포트.
 * 저장소마다 다르게 둬서 서로의 프로필·락·설치한 스크립트가 섞이지 않고 동시에 떠 있어도 된다.
 */
export const TEST_BROWSER = { profile: 'arca-command-core', chromePort: 9337, firefoxPort: 9338 };

/** 사용자가 띄우는 `pnpm dev` 서버 포트 (이 저장소와 아카커맨드를 쓰는 다른 저장소). 테스트에 쓰지 않는다 */
export const USER_PORTS = [3200, 3210, 3220, 3230, 3231];

/** @typedef {{ id: string, name: string, log: string, dir: string, config?: string, sibling?: boolean }} ScriptInfo */

/** @type {ScriptInfo[]} */
const OWN = [
  { id: 'arca-command', name: '아카커맨드', log: '[ArcaCommand]', dir: 'packages/arca-command-core' },
  { id: 'arca-command-test', name: '아카커맨드 테스트', log: '[ArcaCommandTest]', dir: 'packages/test-client' },
  { id: 'arca-command-test-b', name: '아카커맨드 테스트 B', log: '[ArcaCommandTestB]', dir: 'packages/test-client', config: 'vite.config.b.js' },
];

/** @returns {ScriptInfo[]} siblings.local.json에 적은 다른 저장소의 스크립트 (폴더가 있는지는 보지 않는다) */
function readSiblings() {
  /** @type {Record<string, { dir: string, name?: string, log?: string }>} */
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(SIBLINGS_FILE, 'utf8'));
  } catch {
    return [];
  }
  return Object.entries(raw).map(([id, v]) => ({ id, name: v.name ?? id, log: v.log ?? `[${id}]`, dir: path.resolve(REPO_ROOT, v.dir), sibling: true }));
}

/** 알고 있는 모든 스크립트 (로그 접두어용) */
export function knownScripts() {
  return [...OWN, ...readSiblings()];
}

/**
 * 이번에 띄우고 설치할 스크립트: 이 저장소의 것과, 폴더가 있는 다른 저장소의 것. dir은 절대 경로
 * @returns {ScriptInfo[]}
 */
export function activeScripts() {
  const own = OWN.map((s) => ({ ...s, dir: path.join(REPO_ROOT, s.dir) }));
  const siblings = readSiblings().filter((s) => fs.existsSync(path.join(s.dir, s.config ?? 'vite.config.js')));
  return [...own, ...siblings];
}

/** 적었지만 폴더를 찾지 못한 다른 저장소의 스크립트 (안내용) */
export function missingSiblings() {
  const active = new Set(activeScripts().map((s) => s.id));
  return readSiblings().filter((s) => !active.has(s.id));
}
