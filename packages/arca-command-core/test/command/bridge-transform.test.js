// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { useBridgeHarness, tick } from './bridge-harness.js';
import { listTransforms } from '../../src/command/transforms.js';

vi.mock('../../src/command/settings/index.js', () => import('./bridge-mocks.js').then((m) => m.settingsModule));
vi.mock('../../src/command/library-notice.js', () => import('./bridge-mocks.js').then((m) => m.noticeModule));

const h = useBridgeHarness();

describe('입력 변환 프록시', () => {
  it('클라이언트의 변환을 엔진에 등록하고, transform은 메시지로 부른다', async () => {
    h.host();
    const c = h.client();
    const transform = vi.fn(({ before }) => (before.endsWith('->') ? { length: 2, write: '→' } : null));
    const ac = new AbortController();
    c.registerTransform({ places: ['body', 'comment'], triggers: ['>'], transform }, ac.signal);
    await c.ready;
    expect(c.supports('transform')).toBe(true);
    const [proxy] = listTransforms(true);
    expect(proxy.places).toEqual(['body', 'comment']);
    expect(proxy.triggers).toEqual(['>']);
    const r = await proxy.transform({ before: 'a->', lineStart: true, lineEnd: false, rich: true, data: '>', block: 'p' });
    expect(r).toEqual({ length: 2, write: '→' });
    // 옛 아카커맨드처럼 inputType이 없으면 insert, inline은 null
    expect(transform).toHaveBeenCalledWith({ before: 'a->', lineStart: true, lineEnd: false, rich: true, data: '>', block: 'p', inputType: 'insert', inline: null });
    expect(proxy.deletes).toBe(false);
    // 정리하면 엔진에서 빠진다
    ac.abort();
    await tick();
    expect(listTransforms(true)).toEqual([]);
  });

  it('exit 결과·block 문맥을 아는 것을 알리고, 틀린 block은 null로 맞춘다', async () => {
    h.host();
    const c = h.client();
    const transform = vi.fn(({ block, before }) => (block === 'pre' && before === '```' ? { length: 3, exit: true } : null));
    c.registerTransform({ places: ['body'], triggers: ['`'], transform }, new AbortController().signal);
    await c.ready;
    expect(c.supports('transformExit')).toBe(true);
    const [proxy] = listTransforms(true);
    expect(await proxy.transform({ before: '```', lineStart: true, lineEnd: true, rich: true, data: '`', block: 'pre' })).toEqual({ length: 3, exit: true });
    await proxy.transform({ before: 'x', lineStart: true, lineEnd: true, rich: true, data: 'x', block: '<pre>' });
    expect(transform).toHaveBeenLastCalledWith(expect.objectContaining({ block: null }));
    // 옛 아카커맨드처럼 block이 없으면 null
    await proxy.transform({ before: 'x', lineStart: true, lineEnd: true, rich: true, data: 'x' });
    expect(transform).toHaveBeenLastCalledWith(expect.objectContaining({ block: null }));
  });

  it('지우기 표시(deletes)를 넘기고, inputType·inline의 모양을 맞춘다', async () => {
    h.host();
    const c = h.client();
    const transform = vi.fn(({ inputType, inline }) => (inputType === 'delete' && inline?.tag === 'strong' ? { unwrap: { open: '**', close: '*' } } : null));
    c.registerTransform({ places: ['body'], triggers: ['*'], deletes: true, transform }, new AbortController().signal);
    await c.ready;
    expect(c.supports('transformUnwrap')).toBe(true);
    const [proxy] = listTransforms(true);
    expect(proxy.deletes).toBe(true);
    const base = { before: '굵게', lineStart: true, lineEnd: true, rich: true, data: '', block: 'p' };
    expect(await proxy.transform({ ...base, inputType: 'delete', inline: { tag: 'strong', text: '굵게', href: 'x' } })).toEqual({ unwrap: { open: '**', close: '*' } });
    // href는 링크에만
    expect(transform).toHaveBeenLastCalledWith({ ...base, inputType: 'delete', inline: { tag: 'strong', text: '굵게' } });
    await proxy.transform({ ...base, inputType: 'delete', inline: { tag: 'a', text: '링크', href: 'https://a.b' } });
    expect(transform).toHaveBeenLastCalledWith(expect.objectContaining({ inline: { tag: 'a', text: '링크', href: 'https://a.b' } }));
    // 틀린 모양: 모르는 태그·글자가 아님은 null, 모르는 inputType은 insert(그때 inline은 늘 null)
    await proxy.transform({ ...base, inputType: 'delete', inline: { tag: 'script', text: 'x' } });
    expect(transform).toHaveBeenLastCalledWith(expect.objectContaining({ inputType: 'delete', inline: null }));
    await proxy.transform({ ...base, inputType: 'delete', inline: { tag: 'em', text: 3 } });
    expect(transform).toHaveBeenLastCalledWith(expect.objectContaining({ inline: null }));
    await proxy.transform({ ...base, inputType: 'remove', inline: { tag: 'em', text: 'x' } });
    expect(transform).toHaveBeenLastCalledWith(expect.objectContaining({ inputType: 'insert', inline: null }));
  });

  it('지우기를 모르는 아카커맨드처럼 transformUnwrap을 숨기면 deletes를 무시한다', async () => {
    localStorage.setItem('arca-command:debug-hide-service', 'transformUnwrap');
    h.host();
    const c = h.client();
    c.registerTransform({ places: ['body'], deletes: true, transform: () => null }, new AbortController().signal);
    await c.ready;
    expect(c.supports('transformUnwrap')).toBe(false);
    expect(c.supports('transform')).toBe(true);
    expect(listTransforms(true)[0].deletes).toBe(false);
  });

  it('쓸 곳·triggers의 틀린 값은 버린다', async () => {
    h.host();
    const c = h.client();
    await c.ready;
    h.raw.toHost({ t: 'transform', c: 'raw-1', k: '1', def: { places: ['body', 'palette', 3], triggers: ['*', 'ab', 5] } });
    await tick();
    const [proxy] = listTransforms(true);
    expect(proxy.places).toEqual(['body']);
    expect(proxy.triggers).toEqual(['*']);
    expect(proxy.deletes).toBe(false);
    h.raw.toHost({ t: 'untransform', c: 'raw-1', k: '1' });
    await tick();
    expect(listTransforms(true)).toEqual([]);
  });

  it('스크립트가 사라지면 그 변환도 빠진다', async () => {
    h.host();
    const c = h.client();
    c.registerTransform({ places: ['comment'], transform: () => null }, new AbortController().signal);
    await c.ready;
    expect(listTransforms(false)).toHaveLength(1);
    c.close();
    await tick();
    expect(listTransforms(false)).toEqual([]);
  });

  it('입력 변환을 모르는 아카커맨드면 알리고 등록하지 않는다', async () => {
    localStorage.setItem('arca-command:debug-hide-service', 'transform');
    const toast = vi.fn();
    h.host({ services: { toast: ({ text }) => toast(text) } });
    const c = h.client();
    c.registerTransform({ places: ['comment'], transform: () => null }, new AbortController().signal);
    await c.ready;
    await tick();
    expect(c.supports('transform')).toBe(false);
    expect(listTransforms(false)).toEqual([]);
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('아카커맨드를 업데이트해야 쓸 수 있는 기능입니다 (transform)'));
  });

  it('정의가 틀리면 등록할 때 던진다', () => {
    const c = h.client();
    const signal = new AbortController().signal;
    expect(() => c.registerTransform(/** @type {any} */ ({ places: ['body'] }), signal)).toThrow();
    expect(() => c.registerTransform(/** @type {any} */ ({ places: [], transform: () => null }), signal)).toThrow();
    expect(() => c.registerTransform({ places: ['body'], triggers: ['ab'], transform: () => null }, signal)).toThrow();
  });
});
