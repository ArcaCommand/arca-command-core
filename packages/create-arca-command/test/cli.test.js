import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main, readArgs } from '../src/cli.js';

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
