// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { useBridgeHarness, settings, tick, TO_CLIENT, TO_HOST, PROTOCOL } from './bridge-harness.js';
import { listCommands } from '../../src/command/registry.js';
import { fromWire, COMPAT_EVENT, sendAnnounce, listenAnnounce } from 'arca-command-client/protocol';

vi.mock('../../src/command/settings/index.js', () => import('./bridge-mocks.js').then((m) => m.settingsModule));
vi.mock('../../src/command/library-notice.js', () => import('./bridge-mocks.js').then((m) => m.noticeModule));

const h = useBridgeHarness();

/** @returns {any} */
const command = (name) => ({ name, places: ['palette'], description: name, run: () => {} });
const names = () => listCommands().map((c) => c.name);

describe('핸드셰이크', () => {
  it('호스트가 먼저 떠 있으면 클라이언트의 hello에 ready로 답한다', async () => {
    h.host({ services: { toast: () => {} } });
    const c = h.client();
    expect(c.status).toBe('waiting');
    const info = await c.ready;
    expect(c.status).toBe('ready');
    expect(info.page).toEqual({ type: 'write', channel: 'test', articleId: null });
    expect(c.page.type).toBe('write');
    expect(c.hostAttribute).toBe('data-arca-command');
    expect(c.supports('toast')).toBe(true);
    expect(c.supports('upload')).toBe(false);
  });

  it('클라이언트가 먼저 떠 있으면 호스트가 뜰 때 이어지고 등록을 보낸다', async () => {
    const c = h.client();
    c.registerCommand(command('tfirst'), new AbortController().signal);
    await tick();
    expect(c.status).toBe('waiting');
    expect(names()).not.toContain('tfirst');
    h.host();
    await c.ready;
    expect(c.status).toBe('ready');
    expect(names()).toContain('tfirst');
  });

  it('호스트가 다시 뜨면(HMR) 끊겼다가 등록을 모두 다시 보낸다', async () => {
    const first = h.host();
    const c = h.client();
    c.registerCommand(command('thmr'), new AbortController().signal);
    await c.ready;
    const statuses = [];
    c.onStatus((s) => statuses.push(s));
    first.stop();
    expect(c.status).toBe('waiting');
    expect(names()).not.toContain('thmr');
    h.host();
    await tick();
    expect(statuses).toEqual(['waiting', 'ready']);
    expect(names()).toContain('thmr');
  });

  it('호스트가 사라지면 기다리던 호출을 거절한다', async () => {
    const host = h.host({ services: { insertHtml: () => new Promise(() => {}) } });
    const c = h.client();
    await c.ready;
    const p = c.insertHtml('<b>x</b>');
    await tick();
    host.stop();
    await expect(p).rejects.toThrow(/정리/);
  });

  it('사이트 테마가 바뀌면 클라이언트의 isDark를 맞춘다', async () => {
    const host = h.host();
    const c = h.client();
    await c.ready;
    expect(c.isDark()).toBe(false);
    h.setDark(true);
    host.themeChanged();
    expect(c.isDark()).toBe(true);
  });

  it('클라이언트를 닫으면 호스트가 그 등록을 뺀다', async () => {
    h.host();
    const c = h.client();
    c.registerCommand(command('tclose'), new AbortController().signal);
    await c.ready;
    expect(names()).toContain('tclose');
    c.close();
    expect(names()).not.toContain('tclose');
  });

  it('정보 뷰에 이어진 스크립트와 명령어 수를 알린다', async () => {
    h.host();
    const c = h.client({ id: 'tinfo', name: '정보 테스트', version: '2.3.4' });
    c.registerCommand(command('tinfo1'), new AbortController().signal);
    c.registerCommand(command('tinfo2'), new AbortController().signal);
    await c.ready;
    expect(settings.connections()).toEqual([
      { id: 'tinfo', name: '정보 테스트', version: '2.3.4', protocol: PROTOCOL, compatible: true, commands: 2 },
    ]);
  });
});

describe('호환 층 (announce)', () => {
  /** 호환 층으로 오가는 announce를 모은다 */
  const recordAnnounce = () => {
    /** @type {any[]} */
    const got = [];
    const ac = new AbortController();
    listenAnnounce((a) => got.push(a), ac.signal);
    return { got, stop: () => ac.abort() };
  };

  it('양쪽이 뜰 때 ask로 알리고 반대 역할이 답한다', async () => {
    const rec = recordAnnounce();
    h.host();
    const c = h.client({ name: '알림 테스트', version: '3.0.0' });
    await c.ready;
    rec.stop();
    const host = rec.got.find((a) => a.role === 'host' && a.ask);
    const client = rec.got.find((a) => a.role === 'client' && a.ask);
    expect(host).toMatchObject({ name: '명령어 엔진', p: PROTOCOL });
    expect(client).toMatchObject({ name: '알림 테스트', version: '3.0.0', p: PROTOCOL });
    expect(typeof client.client).toBe('string');
    // 먼저 뜬 호스트가 늦게 뜬 클라이언트에 답한다
    expect(rec.got).toContainEqual(expect.objectContaining({ role: 'host', to: client.id, ask: false }));
  });

  it('데이터 층의 ready는 announce로 알아본 호스트에서만 받는다', async () => {
    const c = h.client();
    await tick();
    h.raw.toClient({ t: 'ready', h: 'stranger', info: { page: { type: 'list' } } });
    h.raw.toClient({ t: 'ready', h: 'stranger', to: 'nobody', info: { page: { type: 'list' } } });
    expect(c.status).toBe('waiting');
  });

  it('모양이 틀린 announce는 버린다', async () => {
    const onMismatch = vi.fn();
    h.host({ onMismatch });
    window.dispatchEvent(new CustomEvent(COMPAT_EVENT, { detail: JSON.stringify({ t: 'announce', role: 'client', id: 'x#1', p: '2' }) }));
    window.dispatchEvent(new CustomEvent(COMPAT_EVENT, { detail: JSON.stringify({ t: 'announce', role: 'owner', id: 'x#1', p: 2 }) }));
    window.dispatchEvent(new CustomEvent(COMPAT_EVENT, { detail: '{' }));
    expect(onMismatch).not.toHaveBeenCalled();
    expect(settings.connections()).toEqual([]);
  });
});

describe('아카커맨드가 답했는데 이어지지 못할 때 (다시 연결)', () => {
  it('hello를 보낸 뒤 ready가 없으면 connecting이고, reconnect하면 같은 아카커맨드에도 hello부터 다시 한다', async () => {
    const toHost = h.raw.record(TO_HOST);
    const c = h.client();
    await tick();
    expect(c.connecting).toBe(false);
    // 같은 프로토콜인데 ready를 보내지 않는 아카커맨드 (ask에는 답한다)
    const ac = new AbortController();
    listenAnnounce((a) => {
      if (a.role === 'client' && a.ask) sendAnnounce({ role: 'host', id: 'silent', name: '아카커맨드', version: '0.0.0', p: PROTOCOL, to: a.id });
    }, ac.signal);
    sendAnnounce({ role: 'host', id: 'silent', name: '아카커맨드', version: '0.0.0', p: PROTOCOL, ask: true });
    expect(c.status).toBe('waiting');
    expect(c.connecting).toBe(true);
    const hellos = () => toHost.filter((m) => m.t === 'hello').length;
    expect(hellos()).toBe(1);
    // 같은 아카커맨드가 다시 알려도 hello를 다시 보내지 않는다 (지금까지의 동작)
    sendAnnounce({ role: 'host', id: 'silent', name: '아카커맨드', version: '0.0.0', p: PROTOCOL, ask: true });
    expect(hellos()).toBe(1);
    c.reconnect();
    expect(hellos()).toBe(2);
    ac.abort();
  });

  it('이어져 있으면 reconnect는 아무것도 보내지 않는다', async () => {
    const c = h.client();
    await tick();
    expect(c.connecting).toBe(false);
    h.host();
    await c.ready;
    const toHost = h.raw.record(TO_HOST);
    c.reconnect();
    await tick();
    expect(c.status).toBe('ready');
    expect(c.connecting).toBe(false);
    expect(toHost).toEqual([]);
  });
});

describe('메시지 프로토콜 버전이 다를 때', () => {
  it('클라이언트는 연결하지 않고 mismatch가 되며 hello를 보내지 않는다', async () => {
    const toHost = h.raw.record(TO_HOST);
    const c = h.client();
    await tick();
    sendAnnounce({ role: 'host', id: 'future', name: '아카커맨드', version: '9.0.0', p: PROTOCOL + 1, ask: true });
    expect(c.status).toBe('mismatch');
    expect(c.mismatch).toEqual({ host: PROTOCOL + 1, client: PROTOCOL, name: '아카커맨드', version: '9.0.0' });
    expect(toHost.filter((m) => m.t === 'hello')).toEqual([]);
  });

  it('클라이언트는 ask에 자기 버전으로 답한다 (그 호스트가 안내한다)', async () => {
    const c = h.client({ name: '답 테스트' });
    await tick();
    /** @type {any[]} */
    const got = [];
    const ac = new AbortController();
    listenAnnounce((a) => got.push(a), ac.signal);
    sendAnnounce({ role: 'host', id: 'future', name: '아카커맨드', version: '9.0.0', p: PROTOCOL + 1, ask: true });
    ac.abort();
    expect(c.status).toBe('mismatch');
    expect(got).toContainEqual(expect.objectContaining({ role: 'client', name: '답 테스트', to: 'future', p: PROTOCOL }));
  });

  it('호스트는 연결하지 않고 알린 뒤 정보 뷰에만 보인다', async () => {
    const onMismatch = vi.fn();
    h.host({ onMismatch });
    sendAnnounce({ role: 'client', id: 'old#1', name: '옛 스크립트', version: '0.1.0', p: PROTOCOL + 1, ask: true });
    expect(onMismatch).toHaveBeenCalledWith({ name: '옛 스크립트', version: '0.1.0' }, PROTOCOL + 1);
    expect(settings.connections()).toEqual([
      { id: 'old#1', name: '옛 스크립트', version: '0.1.0', protocol: PROTOCOL + 1, compatible: false, commands: 0 },
    ]);
    // 같은 스크립트가 다시 뜨면 앞의 것을 지운다
    sendAnnounce({ role: 'client', id: 'old#2', name: '옛 스크립트', version: '0.1.0', p: PROTOCOL + 1, ask: true });
    expect(settings.connections().map((x) => x.id)).toEqual(['old#2']);
  });
});

describe('호스트 서비스', () => {
  it('클라이언트가 호출하면 호스트의 서비스가 받고 결과를 돌려준다', async () => {
    const insertHtml = vi.fn(() => 'ok');
    h.host({ services: { insertHtml } });
    const c = h.client();
    await c.ready;
    await expect(c.insertHtml('<b>x</b>')).resolves.toBe('ok');
    expect(insertHtml).toHaveBeenCalledWith({ html: '<b>x</b>' }, expect.anything());
  });

  it('단방향 메시지(fire)는 보내기만 하고, 호스트가 없으면 버린다', async () => {
    const toast = vi.fn();
    const c = h.client();
    c.toast('없을 때');
    await tick();
    h.host({ services: { toast } });
    await c.ready;
    c.toast('안녕', 1000);
    await tick();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith({ text: '안녕', ms: 1000 }, expect.anything());
  });

  it('파일과 진행 상황을 주고받는다 (upload)', async () => {
    let got;
    const upload = vi.fn(async ({ files }, { progress }) => {
      got = files.map(fromWire);
      progress(1);
      return [{ link: 'https://example.com/a.png' }];
    });
    h.host({ services: { upload } });
    const c = h.client();
    await c.ready;
    const onProgress = vi.fn();
    const result = await c.upload([new File(['png'], 'a.png', { type: 'image/png' })], { onProgress });
    expect(result).toEqual([{ link: 'https://example.com/a.png' }]);
    expect(onProgress).toHaveBeenCalledWith(1);
    expect(got[0].name).toBe('a.png');
    expect(await got[0].text()).toBe('png');
  });

  it('서비스가 던진 오류는 메시지로 클라이언트에 간다', async () => {
    h.host({
      services: {
        insertHtml: () => {
          throw new Error('에디터가 없습니다');
        },
      },
    });
    const c = h.client();
    await c.ready;
    await expect(c.insertHtml('x')).rejects.toThrow('에디터가 없습니다');
  });

  it('호출을 취소하면 호스트 서비스의 signal도 abort된다', async () => {
    /** @type {AbortSignal | undefined} */
    let serviceSignal;
    h.host({
      services: {
        upload: (_a, { signal }) => {
          serviceSignal = signal;
          return new Promise(() => {});
        },
      },
    });
    const c = h.client();
    await c.ready;
    const ac = new AbortController();
    const p = c.upload([], { signal: ac.signal });
    await tick();
    ac.abort(new Error('사용자가 취소'));
    await expect(p).rejects.toThrow('사용자가 취소');
    expect(serviceSignal?.aborted).toBe(true);
  });

  it('호스트에 없는 서비스는 보내지 않고 거절하며, 처음 한 번만 토스트로 알린다', async () => {
    const toast = vi.fn();
    h.host({ services: { toast } });
    const c = h.client();
    await c.ready;
    expect(c.supports('insertHtml')).toBe(false);
    await expect(c.insertHtml('x')).rejects.toThrow(/업데이트/);
    await expect(c.insertHtml('x')).rejects.toThrow(/업데이트/);
    await tick();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0][0].text).toMatch(/insertHtml/);
  });

  it('호스트는 등록하지 않은 서비스 호출을 거절한다 (페이지 스크립트가 직접 보낸 것, Object의 속성 이름 포함)', () => {
    h.host({ services: { toast: () => {} } });
    const toClient = h.raw.record(TO_CLIENT);
    h.raw.toHost({ t: 'call', c: 'page#1', n: 1, m: 'eval', a: {} });
    h.raw.toHost({ t: 'call', c: 'page#1', n: 2, m: 'toString', a: {} });
    expect(toClient.filter((m) => m.t === 'reply')).toMatchObject([
      { to: 'page#1', n: 1, ok: false, e: '없는 기능: eval' },
      { to: 'page#1', n: 2, ok: false, e: '없는 기능: toString' },
    ]);
  });

  it('services를 알리지 않는 호스트는 모두 있는 것으로 본다', async () => {
    const c = h.client();
    await tick();
    const toHost = h.raw.record(TO_HOST);
    sendAnnounce({ role: 'host', id: 'old-host', name: '아카커맨드', version: '0.1.0', p: PROTOCOL });
    const me = toHost.find((m) => m.t === 'hello')?.c;
    h.raw.toClient({ t: 'ready', h: 'old-host', to: me, info: { page: { type: 'list' } } });
    await c.ready;
    expect(c.supports('insertHtml')).toBe(true);
    expect(c.supports('anything')).toBe(true);
  });
});
