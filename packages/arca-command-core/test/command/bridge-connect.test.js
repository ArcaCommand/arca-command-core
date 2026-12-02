// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { useBridgeHarness, settings, tick, TO_CLIENT, TO_HOST, PROTOCOL } from './bridge-harness.js';
import { listCommands } from '../../src/command/registry.js';
import { fromWire } from 'arca-command-client/protocol';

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

describe('메시지 프로토콜 버전이 다를 때', () => {
  it('클라이언트는 연결하지 않고 mismatch가 된다', async () => {
    const toHost = h.raw.record(TO_HOST);
    const c = h.client();
    await tick();
    toHost.length = 0;
    h.raw.toClient({ t: 'ready', p: PROTOCOL + 1, h: 'future', info: {} });
    expect(c.status).toBe('mismatch');
    expect(c.mismatch).toEqual({ host: PROTOCOL + 1, client: PROTOCOL });
    // 그 호스트가 안내할 수 있게 자기 버전을 알린다
    expect(toHost).toMatchObject([{ t: 'hello', p: PROTOCOL }]);
  });

  it('호스트는 연결하지 않고 알린 뒤 정보 뷰에만 보인다', async () => {
    const onMismatch = vi.fn();
    h.host({ onMismatch });
    const toClient = h.raw.record(TO_CLIENT);
    h.raw.toHost({ t: 'hello', c: 'old#1', p: PROTOCOL + 1, info: { id: 'old', name: '옛 스크립트', version: '0.1.0' } });
    expect(onMismatch).toHaveBeenCalledWith({ name: '옛 스크립트', version: '0.1.0' }, PROTOCOL + 1);
    expect(toClient).toMatchObject([{ t: 'ready', to: 'old#1', p: PROTOCOL }]);
    expect(settings.connections()).toEqual([
      { id: 'old', name: '옛 스크립트', version: '0.1.0', protocol: PROTOCOL + 1, compatible: false, commands: 0 },
    ]);
    // 등록은 받지 않는다
    h.raw.toHost({ t: 'command', c: 'old#1', k: '1', def: command('told') });
    expect(settings.connections().find((x) => x.id === 'old')?.compatible).toBe(false);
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

  it('services를 알리지 않는 옛 호스트는 모두 있는 것으로 본다', async () => {
    const c = h.client();
    await tick();
    h.raw.toClient({ t: 'ready', p: PROTOCOL, h: 'old-host', info: { page: { type: 'list' } } });
    await c.ready;
    expect(c.supports('insertHtml')).toBe(true);
    expect(c.supports('anything')).toBe(true);
  });
});
