import { execFileSync } from 'node:child_process';

/** 고를 수 있는 패키지 매니저 (질문에 보이는 순서) */
export const PACKAGE_MANAGERS = ['pnpm', 'npm', 'yarn', 'bun'];

/**
 * 매니저마다 다른 명령. install은 의존성 설치, run은 package.json 스크립트 실행 앞부분
 * @type {Record<string, { install: string, run: string }>}
 */
const COMMANDS = {
  pnpm: { install: 'pnpm install', run: 'pnpm' },
  npm: { install: 'npm install', run: 'npm run' },
  yarn: { install: 'yarn', run: 'yarn' },
  bun: { install: 'bun install', run: 'bun run' },
};

/** @param {string} pm */
export const pmCommands = (pm) => COMMANDS[pm];

/**
 * create를 실행한 패키지 매니저. `pnpm create`·`npm create`·`yarn create`·`bun create`는
 * npm_config_user_agent에 `<이름>/<버전> …`을 넣어 준다.
 * @param {string | undefined} userAgent process.env.npm_config_user_agent
 * @returns {{ name: string, version: string | null } | null}
 */
export function detectPackageManager(userAgent) {
  const m = /^([a-z]+)\/(\S+)/.exec(userAgent ?? '');
  if (!m || !PACKAGE_MANAGERS.includes(m[1])) return null;
  return { name: m[1], version: /^\d+\.\d+\.\d+/.test(m[2]) ? m[2] : null };
}

/**
 * 설치된 매니저의 버전 (`<매니저> --version`). 없거나 실패하면 null
 * @param {string} pm
 * @returns {string | null}
 */
export function installedVersion(pm) {
  try {
    const out = execFileSync(pm, ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], shell: process.platform === 'win32', timeout: 15000 });
    const m = /\d+\.\d+\.\d+/.exec(out);
    return m ? m[0] : null;
  } catch {
    return null;
  }
}

/**
 * package.json의 packageManager에 적을 버전. create를 실행한 매니저와 같으면 그 버전을, 아니면 설치된 버전을 쓴다
 * @param {string} pm 고른 매니저
 * @param {{ name: string, version: string | null } | null} detected
 * @param {(pm: string) => string | null} [lookup]
 */
export function resolvePmVersion(pm, detected, lookup = installedVersion) {
  if (detected?.name === pm && detected.version) return detected.version;
  return lookup(pm);
}
