import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TEMPLATES_DIR, VERSIONS, generateFiles, isEmptyDir, outputName, packageJson, render, writeFiles } from '../src/generate.js';
import { PACKAGE_MANAGERS } from '../src/package-managers.js';
import clientPkg from '../../arca-command-client/package.json' with { type: 'json' };

/** @returns {import('../src/options.js').ProjectOptions} */
const options = (over = {}) => ({
  id: 'my-script',
  displayName: '내 스크립트',
  scriptName: 'MyScript',
  description: '내 스크립트: 아카커맨드 명령어',
  author: 'someone',
  namespace: 'someone',
  repo: 'https://github.com/someone/my-script',
  port: 3260,
  pm: 'pnpm',
  pmVersion: '12.23.0',
  ui: true,
  release: true,
  ...over,
});

const now = new Date('2026-12-04T00:00:00Z');
const gen = (over) => generateFiles(options(over), { now });

describe('render', () => {
  it('값과 조건 구역을 채운다', () => {
    expect(render('{{a}}-{{#b}}B{{/b}}{{^b}}notB{{/b}}', { a: 1, b: false })).toBe('1-notB');
    expect(render('[{{#b}}{{#c}}BC{{/c}}{{/b}}]', { b: true, c: true })).toBe('[BC]');
  });

  it('태그만 있는 줄은 줄째 지운다', () => {
    expect(render('a\n{{#b}}\nb\n{{/b}}\nc\n', { b: true })).toBe('a\nb\nc\n');
    expect(render('a\n  {{#b}}\nb\n  {{/b}}\nc\n', { b: false })).toBe('a\nc\n');
  });

  it('없는 값이면 던진다', () => {
    expect(() => render('{{nope}}', {})).toThrow('nope');
    expect(() => render('{{#nope}}x{{/nope}}', {})).toThrow('nope');
  });

  it('GitHub Actions 식(${{ … }})은 건드리지 않는다', () => {
    expect(render('${{ github.token }}', {})).toBe('${{ github.token }}');
  });
});

describe('outputName', () => {
  it('_로 시작하는 파일 이름은 .으로', () => {
    expect(outputName('_gitignore')).toBe('.gitignore');
    expect(outputName('a/_npmrc')).toBe('a/.npmrc');
    expect(outputName('src/main.js')).toBe('src/main.js');
  });
});

describe('generateFiles', () => {
  it('arca-command-client 버전이 이 저장소의 패키지와 같다', () => {
    expect(VERSIONS['arca-command-client']).toBe(clientPkg.version);
  });

  it('기본 파일 목록', () => {
    expect([...gen().keys()]).toEqual([
      '.github/workflows/release.yml',
      '.gitignore',
      'jsconfig.json',
      'LICENSE',
      'package.json',
      'pnpm-workspace.yaml',
      'README.md',
      'src/client.js',
      'src/commands/hello.js',
      'src/commands/hellobox.js',
      'src/main.js',
      'src/main.test.js',
      'src/platform/debug-gate.js',
      'src/platform/log.js',
      'src/platform/storage.js',
      'tools/test/gm-mock.js',
      'userscript.meta.js',
      'vite.config.js',
      'vitest.config.js',
    ]);
  });

  it.each(PACKAGE_MANAGERS.flatMap((pm) => [true, false].map((flag) => [pm, flag])))('%s, 예제·배포 %s: 채우지 않은 자리가 없다', (pm, flag) => {
    for (const [name, content] of gen({ pm, ui: flag, release: flag, repo: flag ? 'https://github.com/a/b' : '', author: flag ? 'a' : '' })) {
      expect(content, name).not.toMatch(/\{\{[#^/]?\w+\}\}/);
      expect(name).not.toMatch(/(^|\/)_/);
    }
  });

  it('화면 예제를 빼면 /hellobox 파일·등록·테스트가 없다', () => {
    const files = gen({ ui: false });
    expect(files.has('src/commands/hellobox.js')).toBe(false);
    expect(files.get('src/main.js')).not.toContain('hellobox');
    expect(files.get('src/main.test.js')).toContain("toEqual(['hello'])");
    expect(files.get('src/main.js')).toContain('const COMMANDS = [helloCommand];');
  });

  it('스크립트 정보가 들어간다', () => {
    const files = gen();
    expect(files.get('src/client.js')).toContain("{ id: 'my-script', name: '내 스크립트', version: __BUILD_VERSION__ }");
    expect(files.get('src/client.js')).toContain("gate: debugGate('my-script')");
    expect(files.get('src/platform/log.js')).toContain("const PREFIX = '[MyScript]';");
    expect(files.get('vite.config.js')).toContain('port: 3260,');
    expect(files.get('vite.config.js')).toContain("fileName: debug ? 'MyScript.debug.user.js' : 'MyScript.user.js'");
    expect(files.get('LICENSE')).toContain('Copyright (c) 2026 someone');
  });

  it('저장소 주소가 있으면 업데이트 주소를, 없으면 넣지 않는다', () => {
    expect(gen().get('userscript.meta.js')).toContain("const REPO = 'https://github.com/someone/my-script';");
    expect(gen().get('userscript.meta.js')).toContain('updateURL');
    const none = gen({ repo: '', release: false, author: '' });
    expect(none.get('userscript.meta.js')).not.toMatch(/REPO|updateURL|author/);
    expect(none.get('README.md')).not.toContain('## 설치');
    expect(none.get('LICENSE')).toContain('Copyright (c) 2026 내 스크립트');
  });

  it('템플릿 줄 끝이 CRLF여도(Windows에서 받은 저장소) LF로 만든다', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'create-arca-command-crlf-'));
    try {
      fs.cpSync(TEMPLATES_DIR, dir, { recursive: true });
      for (const file of fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())) {
        const p = path.join(file.parentPath, file.name);
        fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/\r?\n/g, '\r\n'));
      }
      const crlf = generateFiles(options(), { now, templatesDir: dir });
      for (const [name, content] of crlf) {
        expect(content, name).not.toContain('\r');
        expect(content, name).toBe(gen().get(name));
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('배포 워크플로를 빼면 파일이 없다', () => {
    expect(gen({ release: false }).has('.github/workflows/release.yml')).toBe(false);
  });
});

describe('패키지 매니저', () => {
  const config = { pnpm: 'pnpm-workspace.yaml', npm: '.npmrc', yarn: '.yarnrc.yml', bun: 'bunfig.toml' };

  it.each(PACKAGE_MANAGERS)('%s: 설치 제한에서 arca-command-client를 뺀다 (그 매니저의 설정 파일 하나만)', (pm) => {
    const files = gen({ pm });
    for (const [other, file] of Object.entries(config)) expect(files.has(file), file).toBe(other === pm);
    expect(files.get(config[pm])).toContain('arca-command-client');
  });

  it('설정 키 이름', () => {
    expect(gen({ pm: 'pnpm' }).get('pnpm-workspace.yaml')).toMatch(/^minimumReleaseAgeExclude:\n {2}- arca-command-client$/m);
    expect(gen({ pm: 'npm' }).get('.npmrc')).toMatch(/^min-release-age-exclude\[\]=arca-command-client$/m);
    expect(gen({ pm: 'yarn' }).get('.yarnrc.yml')).toMatch(/^npmPreapprovedPackages:\n {2}- arca-command-client$/m);
    expect(gen({ pm: 'yarn' }).get('.yarnrc.yml')).toMatch(/^nodeLinker: node-modules$/m);
    expect(gen({ pm: 'bun' }).get('bunfig.toml')).toMatch(/^\[install\]\n[\s\S]*^minimumReleaseAgeExcludes = \["arca-command-client"\]$/m);
  });

  it.each([
    ['pnpm', 'pnpm install', 'pnpm dev', 'pnpm install --frozen-lockfile'],
    ['npm', 'npm install', 'npm run dev', 'npm ci'],
    ['yarn', 'yarn', 'yarn dev', 'yarn install --immutable'],
    ['bun', 'bun install', 'bun run dev', 'bun install --frozen-lockfile'],
  ])('%s: README·배포 워크플로의 명령', (pm, install, dev, ci) => {
    const files = gen({ pm });
    expect(files.get('README.md')).toContain(`\n${install}\n`);
    expect(files.get('README.md')).toContain(dev);
    const release = /** @type {string} */ (files.get('.github/workflows/release.yml'));
    expect(release).toContain(ci);
    for (const other of ['pnpm install --frozen-lockfile', 'npm ci', 'yarn install --immutable', 'bun install --frozen-lockfile'].filter((c) => c !== ci)) {
      expect(release).not.toContain(other);
    }
  });

  it('pnpm 버전을 모르면 워크플로가 pnpm 버전을 정한다', () => {
    expect(gen({ pmVersion: '12.23.0' }).get('.github/workflows/release.yml')).not.toContain('version: latest');
    expect(gen({ pmVersion: null }).get('.github/workflows/release.yml')).toContain('version: latest');
  });

  it('package.json의 packageManager', () => {
    expect(packageJson(options({ pm: 'yarn', pmVersion: '4.10.0' })).packageManager).toBe('yarn@4.10.0');
    expect(packageJson(options({ pmVersion: null }))).not.toHaveProperty('packageManager');
  });
});

describe('packageJson', () => {
  it('스크립트와 의존성', () => {
    const pkg = packageJson(options());
    expect(pkg.name).toBe('my-script');
    expect(Object.keys(pkg.scripts)).toEqual(['dev', 'build', 'build:debug', 'test', 'test:watch']);
    expect(pkg.dependencies).toEqual({ 'arca-command-client': `^${clientPkg.version}` });
    expect(Object.keys(pkg.devDependencies)).toEqual(['vite', 'vite-plugin-monkey', 'vitest']);
  });

  it('작성자가 없으면 author를 넣지 않는다', () => {
    expect(packageJson(options({ author: '' }))).not.toHaveProperty('author');
  });
});

describe('writeFiles · isEmptyDir', () => {
  it('폴더를 만들어 쓰고, .git만 있으면 빈 폴더로 본다', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'create-arca-command-'));
    try {
      expect(isEmptyDir(path.join(dir, 'none'))).toBe(true);
      fs.mkdirSync(path.join(dir, '.git'));
      expect(isEmptyDir(dir)).toBe(true);
      writeFiles(dir, new Map([['a/b.txt', 'hi']]));
      expect(fs.readFileSync(path.join(dir, 'a/b.txt'), 'utf8')).toBe('hi');
      expect(isEmptyDir(dir)).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
