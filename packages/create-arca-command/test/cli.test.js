import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAsker, main, readArgs } from '../src/cli.js';

describe('readArgs', () => {
  it('켜고 끄는 옵션은 주지 않으면 undefined', () => {
    expect(readArgs(['dir'])).toMatchObject({ dir: 'dir', ui: undefined, release: undefined, install: undefined, yes: false });
    expect(readArgs(['--ui', '--no-release', '--no-install', '-y'])).toMatchObject({ ui: true, release: false, install: false, yes: true });
  });

  it('값 옵션', () => {
    expect(readArgs(['--pm', 'bun', '--port', '4000', '--script-name', 'X', '--name', '이름'])).toMatchObject({ pm: 'bun', port: '4000', scriptName: 'X', displayName: '이름' });
  });

  it('모르는 옵션은 던진다', () => {
    expect(() => readArgs(['--nope'])).toThrow();
  });
});

describe('main (묻지 않고)', () => {
  let cwd;
  beforeEach(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'create-arca-command-'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => fs.rmSync(cwd, { recursive: true, force: true }));

  const run = (argv, env = {}) => main(argv, { cwd, env, interactive: false });

  it('기본값으로 만든다: 패키지 매니저는 create를 실행한 것', async () => {
    expect(await run(['my-script', '--no-install', '--author', 'someone'], { npm_config_user_agent: 'pnpm/12.23.0 npm/? node/v22' })).toBe(0);
    const dir = path.join(cwd, 'my-script');
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    expect(pkg).toMatchObject({ name: 'my-script', author: 'someone', packageManager: 'pnpm@12.23.0' });
    expect(fs.existsSync(path.join(dir, 'pnpm-workspace.yaml'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'src/commands/hellobox.js'))).toBe(true);
    // 저장소 주소가 없으면 배포 워크플로를 넣지 않는다
    expect(fs.existsSync(path.join(dir, '.github'))).toBe(false);
  });

  it('--pm으로 고른다', async () => {
    await run(['x', '--no-install', '--pm', 'bun', '--no-ui', '--repo', 'a/b'], { npm_config_user_agent: 'bun/1.3.0 npm/? node/v24' });
    const dir = path.join(cwd, 'x');
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).packageManager).toBe('bun@1.3.0');
    expect(fs.existsSync(path.join(dir, 'bunfig.toml'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'src/commands/hellobox.js'))).toBe(false);
    expect(fs.readFileSync(path.join(dir, '.github/workflows/release.yml'), 'utf8')).toContain('oven-sh/setup-bun');
  });

  it('잘못된 값이면 던지고 아무것도 만들지 않는다', async () => {
    await expect(run(['y', '--no-install', '--id', 'Bad Id'])).rejects.toThrow('스크립트 id');
    await expect(run(['y', '--no-install', '--pm', 'deno'])).rejects.toThrow('패키지 매니저');
    await expect(run(['y', '--no-install', '--description', "it's"])).rejects.toThrow('따옴표');
    expect(fs.existsSync(path.join(cwd, 'y'))).toBe(false);
  });

  it('비어 있지 않은 폴더에는 만들지 않는다', async () => {
    fs.mkdirSync(path.join(cwd, 'z'));
    fs.writeFileSync(path.join(cwd, 'z', 'a.txt'), '');
    await expect(run(['z', '--no-install'])).rejects.toThrow('비어 있지 않습니다');
  });
});

describe('질문 (터미널)', () => {
  const BACKSPACE = '\x7f';
  const ENTER = '\r';

  /** 터미널처럼 키를 받는 질문하는 쪽. out()은 지금까지 화면에 쓴 것 */
  function terminal() {
    const input = new PassThrough();
    const output = new PassThrough();
    let written = '';
    output.on('data', (d) => (written += d));
    const ask = createAsker(true, { input, output, terminal: true });
    const tick = () => new Promise((r) => setTimeout(r, 10));
    return { ask, out: () => written, key: async (k) => (input.write(k), tick()) };
  }

  it('백스페이스로 지워도 질문이 화면에 남는다', async () => {
    const t = terminal();
    const answer = t.ask.text('스크립트 id', 'my-script');
    await t.key('ab');
    const before = t.out();
    await t.key(BACKSPACE); // readline이 줄을 다시 그린다
    expect(t.out().slice(before.length)).toContain('스크립트 id (my-script): a');
    await t.key(ENTER);
    expect(await answer).toBe('a');
    t.ask.close();
  });

  it('틀린 답이면 이유를 보이고 다시 묻는다', async () => {
    const t = terminal();
    const answer = t.ask.yesNo('넣을까요?', true);
    await t.key(`x${ENTER}`);
    expect(t.out()).toContain('y 또는 n으로 답합니다');
    await t.key(`n${ENTER}`);
    expect(await answer).toBe(false);
    expect(t.out().split('넣을까요? (Y/n): ').length - 1).toBeGreaterThanOrEqual(2);
    t.ask.close();
  });
});
