import { describe, expect, it } from 'vitest';
import { idFromDir, normalizeRepo, scriptNameFromId, validateId, validateOptions, validatePort, validateScriptName, validateText } from '../src/options.js';
import { detectPackageManager, resolvePmVersion } from '../src/package-managers.js';

describe('기본값', () => {
  it('폴더 이름으로 id를', () => {
    expect(idFromDir('my-script')).toBe('my-script');
    expect(idFromDir('/a/b/My Cool_Script')).toBe('my-cool-script');
    expect(idFromDir('123abc')).toBe('abc');
    expect(idFromDir('한글')).toBe('arca-command-script');
  });

  it('id로 유저스크립트 이름을', () => {
    expect(scriptNameFromId('my-script')).toBe('MyScript');
    expect(scriptNameFromId('image-util-command')).toBe('ImageUtilCommand');
    expect(scriptNameFromId('a1-b2')).toBe('A1B2');
  });
});

describe('검사', () => {
  it('id', () => {
    for (const ok of ['a', 'my-script', 'a1-b2']) expect(validateId(ok), ok).toBeNull();
    for (const bad of ['', 'My', '1a', 'a-', 'a--b', 'a_b', 'a b']) expect(validateId(bad), bad).not.toBeNull();
  });

  it('유저스크립트 이름', () => {
    expect(validateScriptName('MyScript2')).toBeNull();
    for (const bad of ['', '2a', 'My-Script', 'My Script']) expect(validateScriptName(bad), bad).not.toBeNull();
  });

  it('글자: 생성되는 코드를 깨는 글자는 받지 않는다', () => {
    expect(validateText('설명', '한글 설명 (괄호)·점')).toBeNull();
    for (const bad of ["it's", 'a"b', 'a`b', '${x}', 'a\\b', 'a\nb']) expect(validateText('설명', bad), bad).not.toBeNull();
    expect(validateText('설명', '', { required: true })).not.toBeNull();
    expect(validateText('작성자', '')).toBeNull();
  });

  it('저장소 주소를 맞춘다', () => {
    expect(normalizeRepo('')).toBe('');
    expect(normalizeRepo('owner/repo')).toBe('https://github.com/owner/repo');
    expect(normalizeRepo('https://github.com/owner/repo.git')).toBe('https://github.com/owner/repo');
    expect(normalizeRepo('github.com/owner/my.repo/')).toBe('https://github.com/owner/my.repo');
    expect(normalizeRepo('https://gitlab.com/owner/repo')).toBeNull();
    expect(normalizeRepo('owner')).toBeNull();
  });

  it('포트', () => {
    expect(validatePort('3260')).toBeNull();
    for (const bad of ['80', '70000', '3.5', 'abc']) expect(validatePort(bad), bad).not.toBeNull();
  });

  it('모두 검사', () => {
    const o = {
      id: 'my-script',
      displayName: '내 스크립트',
      scriptName: 'MyScript',
      description: '설명',
      author: '',
      namespace: 'my-script',
      repo: '',
      port: 3260,
      pm: 'pnpm',
      pmVersion: null,
      ui: true,
      release: false,
    };
    expect(validateOptions(o)).toEqual([]);
    expect(validateOptions({ ...o, pm: 'deno', repo: 'owner/repo' })).toHaveLength(2);
  });
});

describe('패키지 매니저 찾기', () => {
  it('npm_config_user_agent에서', () => {
    expect(detectPackageManager('pnpm/12.23.0 npm/? node/v22.23.3 win32 x64')).toEqual({ name: 'pnpm', version: '12.23.0' });
    expect(detectPackageManager('npm/12.2.1 node/v22.23.3 win32 x64 workspaces/false')).toEqual({ name: 'npm', version: '12.2.1' });
    expect(detectPackageManager('yarn/4.10.0 npm/? node/v22')).toEqual({ name: 'yarn', version: '4.10.0' });
    expect(detectPackageManager('bun/1.3.0 npm/? node/v24')).toEqual({ name: 'bun', version: '1.3.0' });
    expect(detectPackageManager('deno/2.0.0')).toBeNull();
    expect(detectPackageManager(undefined)).toBeNull();
  });

  it('packageManager 버전: 실행한 매니저와 같으면 그 버전, 아니면 설치된 버전', () => {
    const lookup = (pm) => (pm === 'npm' ? '11.0.0' : null);
    expect(resolvePmVersion('pnpm', { name: 'pnpm', version: '12.23.0' }, lookup)).toBe('12.23.0');
    expect(resolvePmVersion('npm', { name: 'pnpm', version: '12.23.0' }, lookup)).toBe('11.0.0');
    expect(resolvePmVersion('bun', null, lookup)).toBeNull();
  });
});
