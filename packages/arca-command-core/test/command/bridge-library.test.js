// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { useBridgeHarness, settings, notice, tick, TO_CLIENT, PROTOCOL } from './bridge-harness.js';

vi.mock('../../src/command/settings/index.js', () => import('./bridge-mocks.js').then((m) => m.settingsModule));
vi.mock('../../src/command/library-notice.js', () => import('./bridge-mocks.js').then((m) => m.noticeModule));

const h = useBridgeHarness();
const NAME = 'tlib-a/calc';

/** @type {Record<string, (...args: any[]) => any>} */
const methods = {
  add: (a, b) => a + b,
  echo: (v) => v,
  who() {
    return this.from;
  },
  fail: () => {
    throw new Error('계산 실패');
  },
  slow() {
    const { signal } = this;
    methods.lastSignal = signal;
    return new Promise(() => {});
  },
};

/** 라이브러리를 제공하는 클라이언트 */
function provider(version = '1.2.0', signal = new AbortController().signal) {
  const a = h.client({ id: 'tlib-a', name: '제공 쪽' });
  a.provide({ name: NAME, version, description: '덧셈', methods }, signal);
  return a;
}

describe('라이브러리', () => {
  it('제공한 함수를 다른 스크립트가 아카커맨드를 거쳐 호출한다', async () => {
    h.host();
    const a = provider();
    const b = h.client({ id: 'tlib-b', name: '쓰는 쪽' });
    const calc = b.use(NAME, { version: '1.0' });
    await Promise.all([a.ready, b.ready]);
    await calc.whenReady();
    expect(calc.status).toBe('ready');
    expect(calc.available).toBe(true);
    expect(calc.version).toBe('1.2.0');
    expect(calc.provider).toEqual({ id: 'tlib-a', name: '제공 쪽', version: '1.0.0' });
    await expect(calc.call('add', 1, 2)).resolves.toBe(3);
    await expect(calc.call('echo', { a: [1, '둘', null] })).resolves.toEqual({ a: [1, '둘', null] });
    // 제공 쪽은 누가 불렀는지 아카커맨드가 알려 준 것으로 안다
    await expect(calc.call('who')).resolves.toEqual({ id: 'tlib-b', name: '쓰는 쪽' });
  });

  it('제공 쪽의 오류와 없는 함수는 호출한 쪽에서 거절로 받는다', async () => {
    h.host();
    provider();
    const calc = h.client().use(NAME);
    await calc.whenReady();
    await expect(calc.call('fail')).rejects.toThrow('계산 실패');
    await expect(calc.call('nope')).rejects.toThrow(/없는 함수/);
  });

  it('제공 쪽이 늦게 떠도 missing에서 ready로 바뀌고, 기다리던 호출이 이어진다', async () => {
    h.host();
    const calc = h.client().use(NAME);
    await tick();
    expect(calc.status).toBe('missing');
    expect(calc.reason).toMatch(/제공하는 스크립트가 없습니다/);
    const changes = [];
    calc.onChange((s) => changes.push(s));
    const p = calc.call('add', 2, 3);
    provider();
    await expect(p).resolves.toBe(5);
    expect(changes).toEqual(['ready']);
  });

  it('wait: false면 없을 때 바로 거절한다', async () => {
    h.host();
    const calc = h.client().use(NAME);
    await tick();
    await expect(calc.callWith('add', [1, 1], { wait: false })).rejects.toThrow(/제공하는 스크립트가 없습니다/);
  });

  it('버전이 맞지 않으면 version이 되고 호출을 거절한다', async () => {
    h.host();
    provider('1.0.0');
    const calc = h.client().use(NAME, { version: '2' });
    await tick();
    expect(calc.status).toBe('version');
    await expect(calc.call('add', 1, 1)).rejects.toThrow(/버전이 맞지 않습니다/);
  });

  it('응답이 없으면 시간 초과로 거절하고 제공 쪽의 signal을 abort한다', async () => {
    h.host();
    provider();
    const calc = h.client().use(NAME);
    await calc.whenReady();
    await expect(calc.callWith('slow', [], { timeout: 30 })).rejects.toThrow(/시간 초과.*응답이 없습니다/);
    expect(methods.lastSignal?.aborted).toBe(true);
  });

  it('호출한 쪽이 취소하면 제공 쪽의 signal도 abort된다', async () => {
    h.host();
    provider();
    const calc = h.client().use(NAME);
    await calc.whenReady();
    const ac = new AbortController();
    const p = calc.callWith('slow', [], { signal: ac.signal });
    await tick();
    ac.abort(new Error('그만'));
    await expect(p).rejects.toThrow('그만');
    expect(methods.lastSignal?.aborted).toBe(true);
  });

  it('호출한 스크립트가 응답 전에 사라지면 제공 쪽의 signal을 abort한다', async () => {
    h.host();
    provider();
    const b = h.client();
    const calc = b.use(NAME);
    await calc.whenReady();
    calc.call('slow').catch(() => {});
    await tick();
    expect(methods.lastSignal?.aborted).toBe(false);
    b.close();
    expect(methods.lastSignal?.aborted).toBe(true);
  });

  it('제공 쪽이 거두면 missing이 되고 기다리던 호출을 거절한다', async () => {
    h.host();
    const ac = new AbortController();
    provider('1.2.0', ac.signal);
    const calc = h.client().use(NAME);
    await calc.whenReady();
    const p = calc.call('slow');
    await tick();
    ac.abort();
    await expect(p).rejects.toThrow(/거뒀습니다/);
    expect(calc.status).toBe('missing');
  });

  it('제공 쪽 스크립트가 사라져도 missing이 된다', async () => {
    h.host();
    const a = provider();
    const calc = h.client().use(NAME);
    await calc.whenReady();
    a.close();
    expect(calc.status).toBe('missing');
  });

  it('아카커맨드가 다시 뜨면(HMR) waiting을 거쳐 다시 ready가 된다', async () => {
    const first = h.host();
    provider();
    const calc = h.client().use(NAME);
    await calc.whenReady();
    first.stop();
    expect(calc.status).toBe('waiting');
    h.host();
    await calc.whenReady();
    await expect(calc.call('add', 4, 5)).resolves.toBe(9);
  });

  describe('이름 지키기', () => {
    it('클라이언트는 남의 이름으로 제공할 수 없다', () => {
      const b = h.client({ id: 'tlib-b' });
      expect(() => b.provide({ name: NAME, version: '1', methods }, new AbortController().signal)).toThrow(/tlib-b/);
    });

    it('아카커맨드도 hello의 id와 다른 이름은 받지 않는다 (페이지 스크립트의 사칭)', () => {
      h.host();
      const toClient = h.raw.record(TO_CLIENT);
      h.raw.toHost({ t: 'hello', c: 'evil#1', p: PROTOCOL, info: { id: 'evil', name: '사칭', version: '1' } });
      h.raw.toHost({ t: 'provide', c: 'evil#1', k: '1', name: NAME, version: '1.0.0' });
      expect(toClient.find((m) => m.t === 'unprovided')).toMatchObject({ to: 'evil#1', k: '1' });
    });

    it('hello 없이 보낸 provide는 받지 않는다', () => {
      h.host();
      const toClient = h.raw.record(TO_CLIENT);
      h.raw.toHost({ t: 'provide', c: 'tlib-a#x', k: '1', name: NAME, version: '1.0.0' });
      expect(toClient.find((m) => m.t === 'unprovided')?.e).toMatch(/hello/);
    });

    it('먼저 제공한 스크립트가 살아 있으면 같은 이름을 받지 않는다', async () => {
      h.host();
      provider();
      await tick();
      const toClient = h.raw.record(TO_CLIENT);
      h.raw.toHost({ t: 'hello', c: 'tlib-a#2', p: PROTOCOL, info: { id: 'tlib-a', name: '둘째', version: '1' } });
      h.raw.toHost({ t: 'provide', c: 'tlib-a#2', k: '1', name: NAME, version: '9.0.0' });
      expect(toClient.find((m) => m.t === 'unprovided')?.e).toMatch(/이미/);
    });
  });

  it('라이브러리를 모르는 옛 아카커맨드면 unsupported가 된다', async () => {
    localStorage.setItem('arca-command:debug-hide-service', 'provide');
    h.host();
    const calc = h.client().use(NAME);
    await tick();
    expect(calc.status).toBe('unsupported');
    await expect(calc.call('add', 1, 1)).rejects.toThrow(/업데이트/);
  });

  describe('필요한 라이브러리 안내', () => {
    it('info.requires에 적은 것이 없으면 안내 배너에 알리고, 생기면 ready로 바꾼다', async () => {
      h.host();
      const b = h.client({
        id: 'tlib-b',
        name: '쓰는 쪽',
        requires: [{ service: NAME, version: '1.0', name: '계산기', installUrl: 'javascript:alert(1)' }],
      });
      await b.ready;
      expect(notice.entries).toEqual([
        expect.objectContaining({ script: 'tlib-b', scriptName: '쓰는 쪽', service: NAME, name: '계산기', version: '1.0.0', status: 'missing', installUrl: undefined }),
      ]);
      provider();
      await tick();
      expect(notice.entries).toMatchObject([{ status: 'ready', have: '1.2.0' }]);
    });

    it('설정 탭이 없는 라이브러리 스크립트도 라이브러리 뷰에 보이게 탭을 만든다', async () => {
      h.host();
      const a = provider();
      const calc = h.client({ id: 'tlib-b', name: '쓰는 쪽' }).use(NAME);
      await calc.whenReady();
      const tab = settings.scripts.find((s) => s.id === 'tlib-a');
      expect(tab?.items).toEqual([]);
      expect(tab?.libraries()).toEqual({
        provides: [{ name: NAME, version: '1.2.0', description: '덧셈', users: [{ id: 'tlib-b', name: '쓰는 쪽' }] }],
        requires: [],
      });
      a.close();
      expect(settings.scripts.some((s) => s.id === 'tlib-a')).toBe(false);
    });
  });
});
