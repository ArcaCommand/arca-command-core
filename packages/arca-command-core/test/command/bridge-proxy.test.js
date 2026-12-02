// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { useBridgeHarness, settings, tick } from './bridge-harness.js';
import { listCommands, onCommandRefresh } from '../../src/command/registry.js';

vi.mock('../../src/command/settings/index.js', () => import('./bridge-mocks.js').then((m) => m.settingsModule));
vi.mock('../../src/command/library-notice.js', () => import('./bridge-mocks.js').then((m) => m.noticeModule));

const h = useBridgeHarness();

/** 클라이언트에 명령어를 등록하고 호스트 쪽 프록시 정의를 돌려준다 @param {any} def */
async function proxyOf(def, signal = new AbortController().signal) {
  h.host();
  const c = h.client();
  const handle = c.registerCommand({ places: ['palette', 'body', 'comment'], description: def.name, ...def }, signal);
  await c.ready;
  const proxy = listCommands().find((x) => x.name === def.name.toLowerCase());
  if (!proxy) throw new Error(`프록시가 없습니다: ${def.name}`);
  return { c, handle, proxy: /** @type {any} */ (proxy) };
}

/** 엔진이 넘기는 입력 필드 문맥 (메시지로 가지 않는 것도 섞어 둔다) */
const fieldCtx = (extra = {}) => ({
  name: 'tx',
  args: '페코',
  flags: { g: true },
  rich: true,
  ctrl: false,
  text: '/tx -g 페코',
  spot: { not: 'sent' },
  write: () => {},
  ...extra,
});

describe('명령어 프록시', () => {
  it('함수를 뺀 정의를 그대로 옮기고 이름은 소문자로 둔다', async () => {
    const { proxy } = await proxyOf({
      name: 'TDef',
      aliases: ['티'],
      glyph: '🧪',
      usage: 'Enter 그리드 피커',
      args: { label: '검색어', type: '이름' },
      flags: [{ key: 'g', description: '모두' }],
      optionalArgs: true,
      list: { title: '테스트', verb: '열기' },
      enter: 'grid',
    });
    expect(proxy).toMatchObject({
      name: 'tdef',
      aliases: ['티'],
      glyph: '🧪',
      usage: 'Enter 그리드 피커',
      args: { label: '검색어', type: '이름' },
      flags: [{ key: 'g', description: '모두' }],
      optionalArgs: true,
      list: { title: '테스트', verb: '열기' },
      enter: 'grid',
    });
    expect(proxy.suggest).toBeUndefined();
    expect(proxy.pick).toBeUndefined();
  });

  it('suggest는 메시지로 호출하고 Promise 결과도 받는다', async () => {
    const suggest = vi.fn(async ({ args }) => [{ label: args, value: { id: 1 } }]);
    const { proxy } = await proxyOf({ name: 'tsug', suggest });
    await expect(proxy.suggest({ args: '페코', flags: {}, view: 'list' })).resolves.toEqual([{ label: '페코', value: { id: 1 } }]);
    expect(suggest).toHaveBeenCalledWith({ args: '페코', flags: {}, view: 'list' });
  });

  it('그룹·힌트 결과도 그대로 온다', async () => {
    const { proxy } = await proxyOf({
      name: 'tgroup',
      suggest: ({ args }) => (args ? { hint: '없음' } : { groups: [{ title: 'A', candidates: [{ label: 'a' }] }] }),
    });
    await expect(proxy.suggest({ args: '', flags: {}, view: 'grid' })).resolves.toEqual({
      groups: [{ title: 'A', candidates: [{ label: 'a' }] }],
    });
    await expect(proxy.suggest({ args: 'x', flags: {}, view: 'grid' })).resolves.toEqual({ hint: '없음' });
  });

  it('enter 함수는 메시지로 갈 문맥만 받고, target()을 붙여 받는다', async () => {
    const enter = vi.fn(() => ({ write: '결과' }));
    const { proxy } = await proxyOf({ name: 'tenter', enter });
    expect(typeof proxy.enter).toBe('function');
    await expect(proxy.enter(fieldCtx())).resolves.toEqual({ write: '결과' });
    const ctx = enter.mock.calls[0][0];
    expect(ctx).toMatchObject({ name: 'tx', args: '페코', flags: { g: true }, rich: true, ctrl: false, text: '/tx -g 페코' });
    expect(ctx).not.toHaveProperty('spot');
    expect(typeof ctx.target).toBe('function');
  });

  it('pick은 고른 후보와 문맥을 받는다 (Ctrl+Enter 포함)', async () => {
    const pick = vi.fn((choice, ctx) => (ctx.ctrl ? undefined : { write: { html: `<b>${choice.label}</b>`, text: choice.label } }));
    const { proxy } = await proxyOf({ name: 'tpick', pick });
    await expect(proxy.pick({ label: '페코', value: 1 }, fieldCtx())).resolves.toEqual({ write: { html: '<b>페코</b>', text: '페코' } });
    await expect(proxy.pick({ label: '페코', value: 1 }, fieldCtx({ ctrl: true }))).resolves.toBeUndefined();
    expect(pick.mock.calls[0][0]).toEqual({ label: '페코', value: 1 });
  });

  it('run은 팔레트에서 친 것을 받는다', async () => {
    const run = vi.fn();
    const { proxy } = await proxyOf({ name: 'trun', run });
    await proxy.run({ args: 'a', flags: {}, choice: { label: 'a' } });
    expect(run).toHaveBeenCalledWith({ args: 'a', flags: {}, choice: { label: 'a' } });
  });

  it('picture는 Blob을 파일로 옮기고, 없으면 null', async () => {
    const { proxy } = await proxyOf({
      name: 'tpic',
      picture: async (key) => (key === 'none' ? null : new Blob([key], { type: 'image/png' })),
    });
    const file = await proxy.picture('abc');
    expect(file.type).toBe('image/png');
    expect(await file.text()).toBe('abc');
    await expect(proxy.picture('none')).resolves.toBeNull();
  });

  it('콜백이 던진 오류는 엔진 쪽에서 거절로 받는다', async () => {
    const { proxy } = await proxyOf({
      name: 'terr',
      suggest: () => {
        throw new Error('서버 오류');
      },
      pick: async () => {
        throw new Error('늦은 오류');
      },
    });
    await expect(proxy.suggest({ args: '', flags: {}, view: 'list' })).rejects.toThrow('서버 오류');
    await expect(proxy.pick({ label: 'a' }, fieldCtx())).rejects.toThrow('늦은 오류');
  });

  it('refresh는 열린 목록을 다시 맞추게 알린다', async () => {
    const { handle, proxy } = await proxyOf({ name: 'tref', suggest: () => [] });
    const watch = new AbortController();
    const onRefresh = vi.fn();
    onCommandRefresh(onRefresh, watch.signal);
    handle.refresh();
    expect(onRefresh).toHaveBeenCalledWith(proxy);
    watch.abort();
  });

  it('클라이언트에서 signal을 abort하면 명령어가 빠진다', async () => {
    const ac = new AbortController();
    await proxyOf({ name: 'tgone' }, ac.signal);
    ac.abort();
    expect(listCommands().some((x) => x.name === 'tgone')).toBe(false);
  });

  it('클라이언트가 사라진 뒤의 호출은 거절한다', async () => {
    const { c, proxy } = await proxyOf({ name: 'tafter', suggest: () => [] });
    c.close();
    await expect(proxy.suggest({ args: '', flags: {}, view: 'list' })).rejects.toThrow(/스크립트가 없습니다/);
  });
});

describe('설정 프록시', () => {
  /** 기능 쪽 스크립트처럼 값을 저장하는 설정 탭 */
  function store() {
    const state = { enabled: { a: true }, options: { a: { n: 1 } }, custom: {} };
    return {
      state,
      script: {
        id: 'tset',
        name: '설정 테스트',
        version: '1.0.0',
        items: [{ id: 'a', name: '기능 A' }, { bad: true }],
        common: [{ id: 'mod', title: '공통' }],
        read: () => structuredClone(state),
        setEnabled: vi.fn((id, v) => void (state.enabled[id] = v)),
        setOption: vi.fn(async (id, key, v) => {
          state.options[id][key] = v;
          return 'saved';
        }),
        reset: vi.fn(),
        runAction: vi.fn(() => {
          throw new Error('동작 실패');
        }),
      },
    };
  }

  async function connect() {
    h.host();
    const c = h.client({ id: 'tset' });
    const s = store();
    const handle = c.registerSettings(s.script, new AbortController().signal);
    await c.ready;
    expect(settings.scripts).toHaveLength(1);
    return { c, s, handle, proxy: settings.scripts[0] };
  }

  it('함수를 뺀 탭과 처음 값을 받고, id 없는 항목은 버린다', async () => {
    const { proxy } = await connect();
    expect(proxy).toMatchObject({ id: 'tset', name: '설정 테스트', version: '1.0.0', items: [{ id: 'a', name: '기능 A' }], common: [{ id: 'mod' }] });
    expect(proxy.read()).toEqual({ enabled: { a: true }, options: { a: { n: 1 } }, custom: {} });
  });

  it('값을 바꾸면 스크립트의 함수를 부르고, 돌려준 값과 새 상태를 받는다', async () => {
    const { s, proxy } = await connect();
    await expect(proxy.setOption('a', 'n', 3)).resolves.toBe('saved');
    expect(s.script.setOption).toHaveBeenCalledWith('a', 'n', 3);
    expect(proxy.read().options.a.n).toBe(3);
    await proxy.setEnabled('a', false);
    expect(proxy.read().enabled.a).toBe(false);
    await proxy.reset('a');
    expect(s.script.reset).toHaveBeenCalledWith('a');
  });

  it('동작이 던진 오류는 화면 쪽에서 거절로 받는다', async () => {
    const { proxy } = await connect();
    await expect(proxy.runAction('mod', 'go')).rejects.toThrow('동작 실패');
  });

  it('화면 밖에서 값이 바뀌면 changed()로 상태를 다시 보낸다', async () => {
    const { s, handle, proxy } = await connect();
    s.state.enabled.a = false;
    expect(proxy.read().enabled.a).toBe(true);
    const before = settings.refreshes;
    handle.changed();
    expect(proxy.read().enabled.a).toBe(false);
    expect(settings.refreshes).toBeGreaterThan(before);
  });

  it('openSettings는 그 스크립트의 탭을 연다', async () => {
    const { c } = await connect();
    c.openSettings();
    expect(settings.opened).toEqual(['tset']);
  });

  it('클라이언트가 사라지면 탭을 뺀다', async () => {
    const { c } = await connect();
    c.close();
    await tick();
    expect(settings.scripts).toHaveLength(0);
  });
});
