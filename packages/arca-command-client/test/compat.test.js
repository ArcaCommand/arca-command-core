// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { readAnnounce, readNoticeEntries, NOTICE_HOST_ATTR, NOTICE_OWNER_ATTR } from '../src/compat.js';
import { createClient, setupClientNotice } from '../src/index.js';
import { version as CLIENT_VERSION } from '../package.json';

describe('readAnnounce', () => {
  it('맞는 모양만 받고 글자를 자른다', () => {
    expect(readAnnounce({ t: 'announce', role: 'host', id: 'h1', name: '아카커맨드', version: '1.0.0', p: 1, ask: true })).toEqual({
      role: 'host', id: 'h1', name: '아카커맨드', version: '1.0.0', p: 1, client: undefined, ask: true, to: undefined,
    });
    expect(readAnnounce({ t: 'announce', role: 'client', id: 'c1', p: 2, name: 'x'.repeat(200) })?.name).toHaveLength(80);
    // 이름이 없으면 id로
    expect(readAnnounce({ t: 'announce', role: 'client', id: 'c1', p: 2 })?.name).toBe('c1');
  });

  it('모양이 틀리면 null', () => {
    expect(readAnnounce(null)).toBeNull();
    expect(readAnnounce({ t: 'hello', role: 'host', id: 'h', p: 1 })).toBeNull();
    expect(readAnnounce({ t: 'announce', role: 'owner', id: 'h', p: 1 })).toBeNull();
    expect(readAnnounce({ t: 'announce', role: 'host', id: '', p: 1 })).toBeNull();
    expect(readAnnounce({ t: 'announce', role: 'host', id: 'h', p: '1' })).toBeNull();
    expect(readAnnounce({ t: 'announce', role: 'host', id: 'h', p: 1.5 })).toBeNull();
  });
});

describe('readNoticeEntries', () => {
  it('client가 없는 줄과 모양이 틀린 줄은 버린다', () => {
    const raw = JSON.stringify({
      좋은: { kind: 'missing', client: '0.4.1' },
      옛것: { kind: 'missing' },
      틀림: 'x',
      모름: { kind: 'future', client: '9.0.0', update: 1 },
    });
    expect(readNoticeEntries(raw)).toEqual({
      좋은: { kind: 'missing', update: undefined, client: '0.4.1' },
      모름: { kind: 'future', update: undefined, client: '9.0.0' },
    });
    expect(readNoticeEntries('{')).toEqual({});
    expect(readNoticeEntries('[1]')).toEqual({});
    expect(readNoticeEntries(null)).toEqual({});
  });
});

describe('안내 배너의 주인', () => {
  /** @type {AbortController[]} */
  let acs = [];
  afterEach(() => {
    for (const ac of acs) ac.abort();
    acs = [];
    document.body.replaceChildren();
  });

  /** 아카커맨드와 이어지지 않는 클라이언트에 배너를 단다 @param {string} name */
  const notice = (name) => {
    const ac = new AbortController();
    acs.push(ac);
    const client = createClient({ id: name, name, version: '1.0.0' }, { gate: Promise.resolve(false) });
    let never = false;
    setupClientNotice(client, { never: { get: () => never, set: (v) => (never = v) }, signal: ac.signal, waitMs: 0 });
  };
  const hosts = () => document.querySelectorAll(`[${NOTICE_HOST_ATTR}]`);
  const wait = () => new Promise((r) => setTimeout(r, 10));

  it('낮은 판이 그린 배너에 줄을 넣으면 이 판으로 다시 그리고 줄은 옮긴다', async () => {
    const old = document.createElement('div');
    old.setAttribute(NOTICE_HOST_ATTR, '');
    old.setAttribute(NOTICE_OWNER_ATTR, '0.0.1');
    old.setAttribute('data-entries', JSON.stringify({ 옛스크립트: { kind: 'missing', client: '0.0.1' } }));
    document.body.append(old);
    notice('새스크립트');
    await wait();
    expect(hosts()).toHaveLength(1);
    const host = /** @type {HTMLElement} */ (hosts()[0]);
    expect(host).not.toBe(old);
    expect(host.getAttribute(NOTICE_OWNER_ATTR)).toBe(CLIENT_VERSION);
    expect(Object.keys(readNoticeEntries(host.getAttribute('data-entries')))).toEqual(['옛스크립트', '새스크립트']);
  });

  it('같거나 높은 판이 그린 배너는 그대로 두고 줄만 더한다', async () => {
    const top = document.createElement('div');
    top.setAttribute(NOTICE_HOST_ATTR, '');
    top.setAttribute(NOTICE_OWNER_ATTR, '999.0.0');
    document.body.append(top);
    notice('하나');
    notice('둘');
    await wait();
    expect(hosts()).toHaveLength(1);
    expect(hosts()[0]).toBe(top);
    const entries = readNoticeEntries(top.getAttribute('data-entries'));
    expect(entries).toEqual({ 하나: { kind: 'missing', update: undefined, client: CLIENT_VERSION }, 둘: { kind: 'missing', update: undefined, client: CLIENT_VERSION } });
  });
});
