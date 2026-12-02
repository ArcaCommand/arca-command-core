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
    expect(suggest).toHaveBeenCalledWith({ args: '페코', flags: {}, view: 'list', options: {} });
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
    expect(run).toHaveBeenCalledWith({ args: 'a', flags: {}, choice: { label: 'a' }, options: {} });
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

describe('설정', () => {
  /** 저장소 (GM_getValue·GM_setValue 대신) */
  function memory() {
    const map = new Map();
    return { map, storage: { get: (k, d) => (map.has(k) ? map.get(k) : d), set: (k, v) => void map.set(k, v) } };
  }

  const OPTIONS = [
    { key: 'fast', label: '빠르게', type: 'toggle', default: false },
    { key: 'mode', label: '방식', type: 'select', default: 'x', choices: [{ value: 'x', label: '엑스' }, { value: 'y', label: '와이' }] },
  ];

  /** 명령어 둘과 공통 설정 하나를 등록한 클라이언트와, 설정 화면에 보일 스크립트 */
  async function connect({ map, storage } = memory()) {
    h.host();
    const ping = vi.fn(async () => '응답');
    const client = h.client(
      { id: 'tset', name: '설정 테스트' },
      { storage, common: [{ id: 'mod', title: '공통', options: [{ key: 'note', label: '메모', type: 'toggle', default: false }], actions: [{ key: 'ping', label: '확인', run: ping }] }] },
    );
    const suggest = vi.fn(() => []);
    const go = vi.fn(() => '했음');
    const sig = new AbortController().signal;
    const one = client.registerCommand({ name: 'tone', places: ['palette'], description: '하나', options: OPTIONS, actions: [{ key: 'go', label: '실행', run: go }], suggest }, sig);
    const two = client.registerCommand({ name: 'ttwo', title: '  둘째 명령어 ', places: ['body'], description: '둘', defaultEnabled: false }, sig);
    await client.ready;
    const script = settings.scripts.find((s) => s.id === 'tset');
    return { client, script, map, suggest, go, ping, one, two, close: () => client.close() };
  }

  it('스크립트마다 명령어(등록 순서)·공통 설정을 설정 화면에 보인다', async () => {
    const { script, close } = await connect();
    try {
      // title이 있으면 그것을(앞뒤 공백을 떼고), 없으면 /<name>을 보인다. command는 늘 /<name>
      expect(script.items.map((x) => [x.name, x.command])).toEqual([['/tone', '/tone'], ['둘째 명령어', '/ttwo']]);
      expect(script.items[0]).toMatchObject({ description: '하나', places: ['palette'], options: [{ key: 'fast' }, { key: 'mode' }], actions: [{ key: 'go', label: '실행' }] });
      expect(script.common).toMatchObject([{ id: 'mod', title: '공통', actions: [{ key: 'ping' }] }]);
      const [k1, k2] = script.items.map((x) => x.id);
      expect(script.read()).toEqual({
        enabled: { [k1]: true, [k2]: false },
        options: { [k1]: { fast: false, mode: 'x' }, [k2]: {} },
        custom: { [k1]: false, [k2]: false },
        common: { options: { mod: { note: false } }, custom: { mod: false } },
      });
    } finally {
      close();
    }
  });

  it('꺼진 명령어는 등록한 채로 목록에서 빠지고, 켜면 다시 보인다', async () => {
    const { script, map, close } = await connect();
    try {
      const k = script.items[0].id;
      expect(listCommands().some((x) => x.name === 'tone')).toBe(true);
      await script.setEnabled(k, false);
      expect(listCommands().some((x) => x.name === 'tone')).toBe(false);
      expect(script.read().enabled[k]).toBe(false);
      expect(map.get('tone')).toEqual({ enabled: false });
      await script.setEnabled(k, true);
      expect(listCommands().some((x) => x.name === 'tone')).toBe(true);
      // 기본값과 같으면 저장하지 않는다
      expect(map.get('tone')).toBeNull();
    } finally {
      close();
    }
  });

  it('핸들의 enabled로 켜짐을 읽고, 설정 화면에서 바뀌면 onEnabled로 새 값을 받는다', async () => {
    const { script, one, two, close } = await connect();
    try {
      const [k1, k2] = script.items.map((x) => x.id);
      expect([one.enabled, two.enabled]).toEqual([true, false]);
      const onOne = vi.fn();
      const onTwo = vi.fn();
      const stop = new AbortController();
      one.onEnabled(onOne, stop.signal);
      two.onEnabled(onTwo);
      await script.setEnabled(k1, false);
      expect(one.enabled).toBe(false);
      expect(onOne).toHaveBeenLastCalledWith(false);
      // 바뀌지 않으면 부르지 않는다
      await script.setEnabled(k1, false);
      expect(onOne).toHaveBeenCalledTimes(1);
      // 기본값으로 되돌려도 켜짐이 바뀌면 알린다
      await script.reset(k1);
      expect(onOne).toHaveBeenLastCalledWith(true);
      await script.setEnabled(k2, true);
      expect(onTwo).toHaveBeenLastCalledWith(true);
      // 모두 기본값으로: 바뀐 명령어만 알린다
      await script.resetAll();
      expect(onTwo).toHaveBeenLastCalledWith(false);
      expect(onOne).toHaveBeenCalledTimes(2);
      // signal을 abort하면 그만 받는다
      stop.abort();
      await script.setEnabled(k1, false);
      expect(onOne).toHaveBeenCalledTimes(2);
    } finally {
      close();
    }
  });

  it('enabled는 등록 직후(이어지기 전)에도 저장된 값을 읽고, 리스너가 던져도 설정은 바뀐다', async () => {
    const mem = memory();
    mem.map.set('tone', { enabled: false });
    h.host();
    const client = h.client({ id: 'tearly' }, { storage: mem.storage });
    const handle = client.registerCommand({ name: 'tone', places: ['palette'], description: '' }, new AbortController().signal);
    expect(handle.enabled).toBe(false);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    handle.onEnabled(() => {
      throw new Error('리스너 오류');
    });
    await client.ready;
    const script = settings.scripts.find((s) => s.id === 'tearly');
    try {
      await script.setEnabled(script.items[0].id, true);
      expect(handle.enabled).toBe(true);
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
      client.close();
    }
  });

  it('세부 설정은 클라이언트가 이름 키로 저장하고, 콜백은 ctx.options로 받는다', async () => {
    const { script, map, suggest, close } = await connect();
    try {
      const k = script.items[0].id;
      await script.setOption(k, 'mode', 'y');
      await script.setOption(k, 'mode', '없는 값');
      expect(map.get('tone')).toEqual({ options: { mode: 'y' } });
      expect(script.read().options[k]).toEqual({ fast: false, mode: 'y' });
      expect(script.read().custom[k]).toBe(true);
      await listCommands().find((x) => x.name === 'tone')?.suggest?.({ args: '', flags: {}, view: 'palette' });
      expect(suggest).toHaveBeenLastCalledWith({ args: '', flags: {}, view: 'palette', options: { fast: false, mode: 'y' } });
      await script.reset(k);
      expect(script.read().custom[k]).toBe(false);
      expect(script.read().options[k].mode).toBe('x');
    } finally {
      close();
    }
  });

  it('저장된 값은 다음 실행에도 읽고, 없어진 선택지 값은 기본값으로 본다', async () => {
    const mem = memory();
    mem.map.set('tone', { enabled: false, options: { mode: 'z', fast: true } });
    const { script, close } = await connect(mem);
    try {
      const k = script.items[0].id;
      expect(script.read().enabled[k]).toBe(false);
      expect(script.read().options[k]).toEqual({ fast: true, mode: 'x' });
      expect(listCommands().some((x) => x.name === 'tone')).toBe(false);
    } finally {
      close();
    }
  });

  it('동작 버튼은 명령어·공통 설정의 run을 부르고 돌려준 글자를 받는다', async () => {
    const { script, go, ping, close } = await connect();
    try {
      await expect(script.runAction(script.items[0].id, 'go')).resolves.toBe('했음');
      expect(go).toHaveBeenCalled();
      await expect(script.runCommonAction('mod', 'ping')).resolves.toBe('응답');
      expect(ping).toHaveBeenCalled();
      await expect(script.runAction(script.items[0].id, '없음')).rejects.toThrow(/없는 동작/);
    } finally {
      close();
    }
  });

  it('공통 설정은 common:<섹션> 키로 저장하고 client.common으로 읽는다 (바뀌면 onChange)', async () => {
    const { client, script, map, close } = await connect();
    try {
      const mod = client.common('mod');
      const changed = vi.fn();
      mod.onChange(changed);
      await script.setCommonOption('mod', 'note', true);
      expect(map.get('common:mod')).toEqual({ options: { note: true } });
      expect(mod.get()).toEqual({ note: true });
      expect(script.read().common).toEqual({ options: { mod: { note: true } }, custom: { mod: true } });
      expect(changed).toHaveBeenCalledTimes(1);
      await script.resetCommon();
      expect(mod.get()).toEqual({ note: false });
      expect(changed).toHaveBeenCalledTimes(2);
      expect(() => client.common('없음')).toThrow(/없는 공통 설정/);
    } finally {
      close();
    }
  });

  it('모두 기본값으로: 명령어·공통 설정 값을 모두 지운다', async () => {
    const { script, close } = await connect();
    try {
      const [k1, k2] = script.items.map((x) => x.id);
      await script.setEnabled(k2, true);
      await script.setOption(k1, 'fast', true);
      await script.setCommonOption('mod', 'note', true);
      await script.resetAll();
      const r = script.read();
      expect(r.custom).toEqual({ [k1]: false, [k2]: false });
      expect(r.enabled[k2]).toBe(false);
      expect(r.common.custom).toEqual({ mod: false });
      expect(listCommands().some((x) => x.name === 'ttwo')).toBe(false);
    } finally {
      close();
    }
  });

  it('같은 이름의 명령어는 두 번 등록하지 않는다', async () => {
    const { client, close } = await connect();
    try {
      expect(() => client.registerCommand({ name: 'tone', places: [], description: '' }, new AbortController().signal)).toThrow(/같은 이름/);
    } finally {
      close();
    }
  });

  it('openSettings는 그 스크립트를 열고, 클라이언트가 사라지면 설정 화면에서 뺀다', async () => {
    const { client, close } = await connect();
    client.openSettings();
    expect(settings.opened).toEqual(['tset']);
    close();
    await tick();
    expect(settings.scripts.some((s) => s.id === 'tset')).toBe(false);
  });

  it('명령어가 없는 스크립트는 설정 화면에 보이지 않는다', async () => {
    h.host();
    const c = h.client({ id: 'tempty' });
    await c.ready;
    expect(settings.scripts.some((s) => s.id === 'tempty')).toBe(false);
  });
});
