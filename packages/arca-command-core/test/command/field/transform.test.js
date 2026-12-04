// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useFieldHarness, tick } from '../field-harness.js';
import { registerTransform, readTransformResult } from '../../../src/command/transforms.js';

const f = useFieldHarness();

/** 이 테스트에서 등록한 변환 (끝나면 뺀다) @type {AbortController[]} */
let acs = [];
afterEach(() => {
  for (const ac of acs) ac.abort();
  acs = [];
});
/** 정리 신호를 만들어 둔다 */
const signal = () => {
  const ac = new AbortController();
  acs.push(ac);
  return ac;
};

/** `**굵게**` → `[굵게]` (댓글창은 글자만) */
const bold = (extra = {}) => {
  const transform = vi.fn(({ before }) => {
    const m = before.match(/\*\*([^*]+)\*\*$/);
    return m ? { length: m[0].length, write: { html: `<b>${m[1]}</b>`, text: `[${m[1]}]` } } : null;
  });
  const ac = signal();
  registerTransform({ places: ['comment'], triggers: ['*'], transform, ...extra }, ac.signal);
  return { transform, ac };
};

describe('입력 변환', () => {
  it('친 글자마다 커서 앞 글자를 넘기고, 결과대로 바꾼다', async () => {
    const { transform } = bold();
    await f.type('가 **굵게*');
    expect(f.value).toBe('가 **굵게*');
    await f.type('*');
    await tick();
    expect(f.value).toBe('가 [굵게]');
    expect(transform).toHaveBeenLastCalledWith({ before: '가 **굵게**', lineStart: true, lineEnd: true, rich: false, data: '*', block: null, inputType: 'insert', inline: null });
  });

  it('triggers에 없는 글자는 부르지 않는다', async () => {
    const { transform } = bold();
    await f.type('abc');
    expect(transform).not.toHaveBeenCalled();
  });

  it('댓글창은 같은 줄만 넘긴다', async () => {
    const { transform } = bold();
    f.setValue('첫 줄\n둘');
    await f.type('*');
    expect(transform).toHaveBeenLastCalledWith(expect.objectContaining({ before: '둘*', lineStart: true }));
  });

  it('붙여넣은 글자는 보지 않는다', async () => {
    const { transform } = bold();
    f.setValue('**굵게**');
    await tick();
    expect(transform).not.toHaveBeenCalled();
    expect(f.value).toBe('**굵게**');
  });

  it('명령어 목록이 열려 있으면 바꾸지 않는다', async () => {
    const { transform } = bold();
    f.command({ name: 'tx', suggest: () => [{ label: 'x', value: 'x' }] });
    await f.type('/tx **a**');
    expect(transform).not.toHaveBeenCalled();
  });

  it('정리하면(signal) 더 부르지 않는다', async () => {
    const { transform, ac } = bold();
    ac.abort();
    await f.type('**a**');
    expect(transform).not.toHaveBeenCalled();
    expect(f.value).toBe('**a**');
  });

  it('결과가 늦게 오는 동안 글자를 더 쳤으면 바꾸지 않는다', async () => {
    /** @type {(v: any) => void} */
    let resolve = () => {};
    const ac = signal();
    registerTransform({ places: ['comment'], triggers: ['*'], transform: () => new Promise((r) => (resolve = r)) }, ac.signal);
    await f.type('**a*');
    f.field.setRangeText('*', f.caret, f.caret, 'end');
    f.field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '*' }));
    f.field.setRangeText('b', f.caret, f.caret, 'end');
    resolve({ length: 5, write: 'X' });
    await tick();
    expect(f.value).toBe('**a**b');
  });

  it('앞의 변환이 결과를 주지 않으면 다음 변환을 부른다', async () => {
    const ac = signal();
    const first = vi.fn(() => null);
    registerTransform({ places: ['comment'], transform: first }, ac.signal);
    registerTransform({ places: ['comment'], transform: ({ before }) => (before.endsWith('->') ? { length: 2, write: '→' } : null) }, ac.signal);
    await f.type('a->');
    await tick();
    expect(f.value).toBe('a→');
    expect(first).toHaveBeenCalled();
  });

  it('댓글창에서 block 결과는 아무것도 하지 않는다', async () => {
    const ac = signal();
    registerTransform({ places: ['comment'], triggers: [' '], transform: ({ before, lineStart }) => (lineStart && before === '# ' ? { length: 2, block: 'h1' } : null) }, ac.signal);
    await f.type('# ');
    await tick();
    expect(f.value).toBe('# ');
  });

  it('line 결과는 커서가 있는 줄 전체를 바꾼다 (댓글창은 text)', async () => {
    const ac = signal();
    registerTransform({ places: ['comment'], triggers: [' '], transform: ({ before, lineStart, lineEnd }) => (lineStart && lineEnd && before === '::: ' ? { line: { html: '<details></details>', text: '[접기]' } } : null) }, ac.signal);
    f.setValue('첫 줄\n');
    await f.type('::: ');
    await tick();
    expect(f.value).toBe('첫 줄\n[접기]');
  });

  it('댓글창에서 exit 결과는 아무것도 하지 않는다', async () => {
    const ac = signal();
    registerTransform({ places: ['comment'], triggers: ['`'], transform: ({ before }) => (before.endsWith('```') ? { length: 3, exit: true } : null) }, ac.signal);
    f.setValue('첫 줄\n');
    await f.type('```');
    await tick();
    expect(f.value).toBe('첫 줄\n```');
  });

  it('글자를 칠 때 온 unwrap 결과는 버리고 다음 변환을 부른다', async () => {
    const ac = signal();
    registerTransform({ places: ['comment'], transform: () => ({ unwrap: { open: '**', close: '*' } }) }, ac.signal);
    registerTransform({ places: ['comment'], transform: ({ before }) => (before.endsWith('->') ? { length: 2, write: '→' } : null) }, ac.signal);
    await f.type('a->');
    await tick();
    expect(f.value).toBe('a→');
  });

  it('본문만 쓰는 변환은 댓글창에서 부르지 않는다', async () => {
    const { transform } = bold({ places: ['body'] });
    await f.type('**a**');
    expect(transform).not.toHaveBeenCalled();
  });
});

describe('변환 결과 모양 확인', () => {
  it('맞는 모양만 받는다', () => {
    expect(readTransformResult({ length: 2, write: 'x' }, 5)).toEqual({ length: 2, write: 'x' });
    expect(readTransformResult({ length: 2, write: { html: '<b>x</b>', text: 'x' } }, 5)).toEqual({ length: 2, write: { html: '<b>x</b>', text: 'x' } });
    expect(readTransformResult({ length: 2, block: 'h2' }, 5)).toEqual({ length: 2, block: 'h2' });
    expect(readTransformResult({ line: { html: '<details></details>', text: '' } }, 0)).toEqual({ line: { html: '<details></details>', text: '' } });
    expect(readTransformResult({ length: 3, exit: true }, 3)).toEqual({ length: 3, exit: true });
    expect(readTransformResult({ unwrap: { open: '**', close: '*' } }, 0)).toEqual({ unwrap: { open: '**', close: '*' } });
    expect(readTransformResult({ unwrap: { open: '', close: '' }, extra: 1 }, 0)).toEqual({ unwrap: { open: '', close: '' } });
  });

  it('틀린 모양은 버린다', () => {
    expect(readTransformResult(null, 5)).toBeNull();
    expect(readTransformResult({ length: 6, write: 'x' }, 5)).toBeNull();
    expect(readTransformResult({ length: -1, write: 'x' }, 5)).toBeNull();
    expect(readTransformResult({ length: 1.5, write: 'x' }, 5)).toBeNull();
    expect(readTransformResult({ length: 1, write: { html: 'x' } }, 5)).toBeNull();
    expect(readTransformResult({ length: 1, block: 'script' }, 5)).toBeNull();
    expect(readTransformResult({ length: 1 }, 5)).toBeNull();
    expect(readTransformResult({ line: { html: '<b></b>' } }, 5)).toBeNull();
    expect(readTransformResult({ line: '<b></b>' }, 5)).toBeNull();
    expect(readTransformResult({ length: 3, exit: 1 }, 5)).toBeNull();
    expect(readTransformResult({ length: 6, exit: true }, 5)).toBeNull();
    expect(readTransformResult({ unwrap: { open: '**' } }, 5)).toBeNull();
    expect(readTransformResult({ unwrap: '**' }, 5)).toBeNull();
    expect(readTransformResult({ unwrap: { open: 1, close: '' } }, 5)).toBeNull();
    expect(readTransformResult({ unwrap: { open: '', close: 'x'.repeat(5000) } }, 5)).toBeNull();
  });
});
