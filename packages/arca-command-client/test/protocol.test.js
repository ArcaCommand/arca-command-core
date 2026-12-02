import { describe, expect, it } from 'vitest';
import { satisfies, parseVersion, versionText, serviceScript, toWire, fromWire, errorText } from '../src/protocol.js';

describe('parseVersion', () => {
  it('정수와 줄인 버전', () => {
    expect(parseVersion(2)).toEqual([2, 0, 0]);
    expect(parseVersion('1.2')).toEqual([1, 2, 0]);
    expect(parseVersion(' 1.2.3 ')).toEqual([1, 2, 3]);
    expect(parseVersion('0.2.0-beta.1')).toEqual([0, 2, 0]);
  });

  it('모양이 틀리면 null', () => {
    expect(parseVersion(-1)).toBeNull();
    expect(parseVersion(1.5)).toBeNull();
    expect(parseVersion('v1')).toBeNull();
    expect(parseVersion('1.2.3.4')).toBeNull();
    expect(parseVersion(null)).toBeNull();
  });

  it('versionText', () => {
    expect(versionText(2)).toBe('2.0.0');
    expect(versionText('x')).toBe('');
  });
});

describe('satisfies (caret 규칙)', () => {
  it('필요한 버전이 없으면 늘 채운다', () => {
    expect(satisfies('1.0.0')).toBe(true);
    expect(satisfies('1.0.0', '')).toBe(true);
  });

  it.each([
    ['1.2.3', '1.2.0', true],
    ['1.2.0', '1.2.0', true],
    ['1.9.0', '1.2.5', true],
    ['1.1.9', '1.2.0', false],
    ['1.2.0', '1.2.1', false],
    ['2.0.0', '1.0.0', false],
    ['0.3.1', '0.3.0', true],
    ['0.4.0', '0.3.0', false],
    ['0.3.0', '0.3.1', false],
    [2, '2', true],
    ['abc', '1.0.0', false],
    ['1.0.0', 'abc', false],
  ])('%s가 ^%s를 채우는지: %s', (have, want, ok) => {
    expect(satisfies(have, want)).toBe(ok);
  });
});

describe('serviceScript', () => {
  it('서비스 이름에서 스크립트 id', () => {
    expect(serviceScript('arca-command-test/calc')).toBe('arca-command-test');
    expect(serviceScript('a.b_c/d-e')).toBe('a.b_c');
  });

  it('모양이 틀리면 null', () => {
    expect(serviceScript('calc')).toBeNull();
    expect(serviceScript('a/b/c')).toBeNull();
    expect(serviceScript('a b/c')).toBeNull();
    expect(serviceScript(1)).toBeNull();
  });
});

describe('toWire·fromWire', () => {
  it('파일을 이름·종류·내용 그대로 옮긴다 (호출 스택을 넘기는 큰 파일도)', async () => {
    const bytes = new Uint8Array(0x8000 * 2 + 123).map((_, i) => i % 256);
    const wire = await toWire(new File([bytes], 'a.png', { type: 'image/png' }));
    expect(wire.name).toBe('a.png');
    expect(wire.type).toBe('image/png');
    expect(JSON.parse(JSON.stringify(wire))).toEqual(wire);
    const file = fromWire(wire);
    expect(file.name).toBe('a.png');
    expect(file.type).toBe('image/png');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
  });

  it('이름 없는 Blob은 file이라는 이름으로 받는다', async () => {
    const wire = await toWire(new Blob(['hi'], { type: 'text/plain' }));
    expect(wire.name).toBe('');
    const file = fromWire(wire);
    expect(file.name).toBe('file');
    expect(await file.text()).toBe('hi');
  });
});

describe('errorText', () => {
  it('Error는 메시지, 그 밖은 글자로', () => {
    expect(errorText(new Error('실패'))).toBe('실패');
    expect(errorText('그냥')).toBe('그냥');
    expect(errorText(42)).toBe('42');
  });
});
