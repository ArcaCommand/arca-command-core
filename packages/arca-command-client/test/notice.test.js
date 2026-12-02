// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupClientNotice, NOTICE_EVENT } from '../src/notice.js';
import { NOTICE_HOST_ATTR, readNoticeEntries } from '../src/compat.js';
import { LIBRARY_SERVICE } from '../src/protocol.js';

// 아카커맨드가 없거나 버전이 맞지 않을 때의 안내 배너 (notice.js).
// 배너는 클라이언트의 상태(status·mismatch·supports)만 보므로 상태를 바꿀 수 있는 가짜 클라이언트로 테스트한다.

const WAIT = 2000;

/** @type {AbortController[]} */
let acs = [];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  for (const ac of acs) ac.abort();
  acs = [];
  document.body.replaceChildren();
  vi.useRealTimers();
});

/**
 * 가짜 클라이언트에 배너를 단다 (페이지 하나에 뜬 스크립트 하나)
 * @param {string} name
 * @param {{ status?: string, never?: boolean, requires?: string[], services?: string[], installUrl?: string }} [o]
 */
function script(name, { status = 'waiting', never = false, requires, services = [LIBRARY_SERVICE], installUrl } = {}) {
  const ac = new AbortController();
  acs.push(ac);
  /** @type {Set<(s: string) => void>} */
  const listeners = new Set();
  const store = { never };
  const client = {
    info: { name, requires },
    status,
    /** @type {{ host: number, client: number } | null} */
    mismatch: null,
    onStatus: (fn) => listeners.add(fn),
    supports: (m) => client.status === 'ready' && services.includes(m),
  };
  setupClientNotice(/** @type {any} */ (client), {
    never: { get: () => store.never, set: (v) => (store.never = v) },
    signal: ac.signal,
    waitMs: WAIT,
    ...(installUrl !== undefined ? { installUrl } : {}),
  });
  return {
    store,
    ac,
    /** @param {string} s @param {{ host: number, client: number }} [mismatch] */
    set(s, mismatch) {
      client.status = s;
      client.mismatch = mismatch ?? null;
      for (const fn of listeners) fn(s);
    },
  };
}

/** 그린 배너를 읽는다 (MutationObserver로 다시 그리므로 한 틱 기다린다) */
async function banner() {
  await vi.advanceTimersByTimeAsync(0);
  const hosts = document.querySelectorAll(`[${NOTICE_HOST_ATTR}]`);
  const host = /** @type {HTMLElement | undefined} */ (hosts[0]);
  const root = host?.shadowRoot;
  return {
    count: hosts.length,
    entries: readNoticeEntries(host?.getAttribute('data-entries') ?? null),
    solo: !!root?.querySelector('.solo'),
    rows: [...(root?.querySelectorAll('.lines li') ?? [])].map((li) => li.textContent?.replace(/\s+/g, ' ').trim()),
    text: root?.querySelector('.box')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    installs: root?.querySelectorAll('.install').length ?? 0,
    theme: host?.dataset.theme,
  };
}
/** @param {'close' | 'never' | 'install'} which */
const click = (which) => /** @type {HTMLElement | null} */ (document.querySelector(`[${NOTICE_HOST_ATTR}]`)?.shadowRoot?.querySelector(`.${which}`))?.click();

describe('아카커맨드가 없을 때', () => {
  it('대기 시간이 지나도 이어지지 않으면 스크립트 이름 없는 아카커맨드 설치 카드를 띄운다 (늘 어두운 테마)', async () => {
    script('하나');
    await vi.advanceTimersByTimeAsync(WAIT - 1);
    expect((await banner()).count).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    const b = await banner();
    expect(b).toMatchObject({ count: 1, solo: true, installs: 1, theme: 'dark' });
    expect(b.text).toContain('아카커맨드를 설치');
    expect(b.text).not.toContain('하나');
  });

  it('스크립트가 여럿이어도 카드는 하나이고 줄만 늘어난다', async () => {
    script('하나');
    script('둘');
    await vi.advanceTimersByTimeAsync(WAIT);
    const b = await banner();
    expect(b.count).toBe(1);
    expect(b.solo).toBe(true);
    expect(Object.keys(b.entries)).toEqual(['하나', '둘']);
  });

  it('대기 시간 안에 이어지면(지연 로드) 띄우지 않는다', async () => {
    const s = script('하나');
    await vi.advanceTimersByTimeAsync(WAIT / 2);
    s.set('ready');
    await vi.advanceTimersByTimeAsync(WAIT);
    expect((await banner()).count).toBe(0);
  });

  it('띄운 뒤 이어지면 자기 줄을 빼고, 줄이 없으면 배너를 지운다', async () => {
    const a = script('하나');
    const b = script('둘');
    await vi.advanceTimersByTimeAsync(WAIT);
    a.set('ready');
    expect(Object.keys((await banner()).entries)).toEqual(['둘']);
    b.set('ready');
    expect((await banner()).count).toBe(0);
  });

  it('스크립트가 멈추면(signal abort) 자기 줄을 뺀다', async () => {
    const a = script('하나');
    script('둘');
    await vi.advanceTimersByTimeAsync(WAIT);
    a.ac.abort();
    expect(Object.keys((await banner()).entries)).toEqual(['둘']);
  });

  it('설치 주소가 빈 글자면 설치 버튼을 보이지 않는다', async () => {
    script('하나', { installUrl: '' });
    await vi.advanceTimersByTimeAsync(WAIT);
    expect((await banner()).installs).toBe(0);
  });

  it('설치 버튼은 설치 주소를 새 탭으로 연다', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    script('하나', { installUrl: 'https://example.test/a.user.js' });
    await vi.advanceTimersByTimeAsync(WAIT);
    click('install');
    expect(open).toHaveBeenCalledWith('https://example.test/a.user.js', '_blank', 'noopener');
    open.mockRestore();
  });
});

describe('닫기·다시 보지 않기', () => {
  it('닫기: 배너가 사라지고 이 페이지에서는 다시 띄우지 않지만, 새 페이지에서는 다시 뜬다', async () => {
    const s = script('하나');
    await vi.advanceTimersByTimeAsync(WAIT);
    click('close');
    expect((await banner()).count).toBe(0);
    expect(s.store.never).toBe(false);
    // 같은 페이지: 상태가 다시 와도 띄우지 않는다
    s.set('waiting');
    await vi.advanceTimersByTimeAsync(WAIT);
    expect((await banner()).count).toBe(0);
    // 새로 고친 페이지 (setup을 새로)
    s.ac.abort();
    script('하나', { never: s.store.never });
    await vi.advanceTimersByTimeAsync(WAIT);
    expect((await banner()).count).toBe(1);
  });

  it('다시 보지 않기는 window 이벤트로 모든 스크립트에 알리고, 스크립트마다 저장한다', async () => {
    const seen = [];
    const listen = new AbortController();
    acs.push(listen);
    window.addEventListener(NOTICE_EVENT, (e) => seen.push(JSON.parse(/** @type {CustomEvent} */ (e).detail).t), { signal: listen.signal });
    const a = script('하나');
    const b = script('둘');
    await vi.advanceTimersByTimeAsync(WAIT);
    click('never');
    expect(seen).toEqual(['never']);
    expect(a.store.never).toBe(true);
    expect(b.store.never).toBe(true);
  });

  it('다시 보지 않기: 저장해 두고 새로 고쳐도 띄우지 않는다', async () => {
    const s = script('하나');
    await vi.advanceTimersByTimeAsync(WAIT);
    click('never');
    expect((await banner()).count).toBe(0);
    s.ac.abort();
    script('하나', { never: s.store.never });
    await vi.advanceTimersByTimeAsync(WAIT * 2);
    expect((await banner()).count).toBe(0);
  });

  it('한 번 이어지면 다시 보지 않기를 푼다 (나중에 아카커맨드가 없으면 다시 알린다)', async () => {
    const s = script('하나', { never: true });
    s.set('ready');
    expect(s.store.never).toBe(false);
    s.ac.abort();
    script('하나', { never: s.store.never });
    await vi.advanceTimersByTimeAsync(WAIT);
    expect((await banner()).count).toBe(1);
  });
});

describe('버전이 맞지 않을 때 (스크립트별 목록 카드)', () => {
  it('아카커맨드의 프로토콜이 더 높으면 그 스크립트를 업데이트하라고 알린다 (버튼 없음)', async () => {
    const s = script('하나');
    s.set('mismatch', { host: 9, client: 1 });
    const b = await banner();
    expect(b.solo).toBe(false);
    expect(b.rows).toEqual(['하나아카커맨드와 버전 맞지 않음 · 하나 업데이트']);
    expect(b.installs).toBe(0);
  });

  it('아카커맨드의 프로토콜이 더 낮으면 아카커맨드가 옛 버전이라고 알린다 (업데이트 버튼)', async () => {
    const s = script('하나');
    s.set('mismatch', { host: 1, client: 9 });
    const b = await banner();
    expect(b.rows).toEqual(['하나아카커맨드가 옛 버전업데이트']);
    expect(b.installs).toBe(1);
  });

  it('필요한 라이브러리가 있는데 아카커맨드가 라이브러리를 모르면(옛 판) 아카커맨드를 업데이트하라고 알린다', async () => {
    const s = script('하나', { requires: ['x/lib'], services: [] });
    s.set('ready');
    const b = await banner();
    expect(b.rows).toEqual(['하나아카커맨드가 옛 버전업데이트']);
    // 라이브러리를 쓰지 않는 스크립트는 알리지 않는다
    const t = script('둘', { services: [] });
    t.set('ready');
    expect(Object.keys((await banner()).entries)).toEqual(['하나']);
  });

  it('아카커맨드 없음과 섞이면 목록 카드로 바뀌고 줄마다 알린다', async () => {
    script('하나');
    const s = script('둘');
    await vi.advanceTimersByTimeAsync(WAIT);
    expect((await banner()).solo).toBe(true);
    s.set('mismatch', { host: 9, client: 1 });
    const b = await banner();
    expect(b.count).toBe(1);
    expect(b.solo).toBe(false);
    expect(b.rows).toEqual(['하나아카커맨드 없음설치', '둘아카커맨드와 버전 맞지 않음 · 둘 업데이트']);
  });

  it('다시 보지 않기를 눌렀으면 버전 불일치도 띄우지 않는다', async () => {
    const s = script('하나', { never: true });
    s.set('mismatch', { host: 9, client: 1 });
    expect((await banner()).count).toBe(0);
  });
});
