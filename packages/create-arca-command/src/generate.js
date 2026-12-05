import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pmCommands } from './package-managers.js';

export const TEMPLATES_DIR = fileURLToPath(new URL('../templates', import.meta.url));

/**
 * 생성되는 프로젝트의 의존성 버전.
 * arca-command-client는 이 저장소의 packages/arca-command-client 버전과 같게 둔다 (테스트가 확인한다)
 */
export const VERSIONS = {
  'arca-command-client': '0.11.0',
  vite: '8.3.8',
  'vite-plugin-monkey': '8.1.1',
  vitest: '5.1.2',
};

/**
 * 템플릿을 채운다.
 * - `{{key}}`: 값으로 바꾼다 (없는 키면 던진다)
 * - `{{#key}}…{{/key}}`: 값이 참일 때만, `{{^key}}…{{/key}}`: 거짓일 때만 둔다. 태그만 있는 줄은 줄째 지운다
 * @param {string} text
 * @param {Record<string, unknown>} data
 */
export function render(text, data) {
  let out = text.replace(/^[ \t]*(\{\{[#^/]\w+\}\})[ \t]*\r?\n/gm, '$1');
  const section = /\{\{([#^])(\w+)\}\}([\s\S]*?)\{\{\/\2\}\}/g;
  for (let prev = ''; prev !== out; ) {
    prev = out;
    out = out.replace(section, (_, kind, key, body) => {
      if (!(key in data)) throw new Error(`템플릿 값 없음: ${key}`);
      return (kind === '#') === Boolean(data[key]) ? body : '';
    });
  }
  return out.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in data)) throw new Error(`템플릿 값 없음: ${key}`);
    return String(data[key]);
  });
}

/**
 * 템플릿에 넘길 값
 * @param {import('./options.js').ProjectOptions} o
 * @param {Date} [now]
 */
export function templateData(o, now = new Date()) {
  const cmd = pmCommands(o.pm);
  return {
    id: o.id,
    displayName: o.displayName,
    scriptName: o.scriptName,
    description: o.description,
    author: o.author,
    namespace: o.namespace,
    repo: o.repo,
    port: o.port,
    ui: o.ui,
    release: o.release,
    pnpm: o.pm === 'pnpm',
    npm: o.pm === 'npm',
    yarn: o.pm === 'yarn',
    bun: o.pm === 'bun',
    pmVersion: o.pmVersion ?? '',
    pmInstall: cmd.install,
    pmRun: cmd.run,
    year: now.getFullYear(),
    licenseHolder: o.author || o.displayName,
  };
}

/**
 * 폴더 안의 파일 (상대 경로, `/`로 나눔)
 * @param {string} dir
 * @returns {string[]}
 */
function listFiles(dir, base = dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name)).split(path.sep).join('/')]))
    .sort();
}

/**
 * 템플릿 파일 이름 → 생성할 파일 이름. npm은 패키지에서 `.gitignore`·`.npmrc`를 빼거나 바꾸므로 템플릿에는 `_`로 두고 여기서 `.`으로 되돌린다
 * @param {string} rel
 */
export const outputName = (rel) => rel.replace(/(^|\/)_([^/]+)$/, '$1.$2');

/** @param {import('./options.js').ProjectOptions} o */
export function packageJson(o) {
  return {
    name: o.id,
    version: '0.1.0',
    description: o.description,
    ...(o.author ? { author: o.author } : {}),
    license: 'MIT',
    private: true,
    type: 'module',
    ...(o.pmVersion ? { packageManager: `${o.pm}@${o.pmVersion}` } : {}),
    scripts: {
      dev: 'vite',
      build: 'vite build',
      'build:debug': 'vite build --mode debug',
      test: 'vitest run',
      'test:watch': 'vitest',
    },
    dependencies: {
      'arca-command-client': `^${VERSIONS['arca-command-client']}`,
    },
    devDependencies: {
      vite: `^${VERSIONS.vite}`,
      'vite-plugin-monkey': `^${VERSIONS['vite-plugin-monkey']}`,
      vitest: `^${VERSIONS.vitest}`,
    },
  };
}

/**
 * 생성할 파일 (경로 → 내용). 디스크에 쓰지 않는다
 * @param {import('./options.js').ProjectOptions} o
 * @param {{ now?: Date, templatesDir?: string }} [opts]
 * @returns {Map<string, string>}
 */
export function generateFiles(o, { now, templatesDir = TEMPLATES_DIR } = {}) {
  const data = templateData(o, now);
  const groups = ['base', o.ui && 'ui', o.release && 'release', `pm/${o.pm}`].filter(Boolean);
  /** @type {Map<string, string>} */
  const files = new Map();
  for (const group of groups) {
    const dir = path.join(templatesDir, group);
    for (const rel of listFiles(dir)) {
      // 저장소를 Windows에서 받으면 템플릿 줄 끝이 CRLF가 될 수 있으므로 LF로 맞춘다
      const text = fs.readFileSync(path.join(dir, rel), 'utf8').replace(/\r\n/g, '\n');
      files.set(outputName(rel), render(text, data));
    }
  }
  files.set('package.json', `${JSON.stringify(packageJson(o), null, 2)}\n`);
  return new Map([...files].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * 폴더가 비었는지 (없어도 빈 것으로 본다). `.git`만 있으면 빈 것으로 본다
 * @param {string} dir
 */
export function isEmptyDir(dir) {
  if (!fs.existsSync(dir)) return true;
  return fs.readdirSync(dir).every((name) => name === '.git');
}

/**
 * 파일을 쓴다
 * @param {string} dir
 * @param {Map<string, string>} files
 */
export function writeFiles(dir, files) {
  for (const [rel, content] of files) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}
