/**
 * 호스트(startBridge)와 클라이언트(createClient)를 한 창에 띄워 메시지를 실제로 주고받는 테스트 도우미.
 * 레지스트리·메시지는 진짜를 쓰고, 화면(설정 화면·라이브러리 안내 배너)은 가짜 모듈로 바꿔 받은 것만 기록한다.
 *
 * 테스트 파일에서:
 *   // @vitest-environment happy-dom
 *   vi.mock('../../src/command/settings/index.js', () => import('./bridge-mocks.js').then((m) => m.settingsModule));
 *   vi.mock('../../src/command/library-notice.js', () => import('./bridge-mocks.js').then((m) => m.noticeModule));
 *   const h = useBridgeHarness();
 */
import { afterEach, beforeEach, vi } from 'vitest';
import { createClient } from 'arca-command-client';
import { TO_CLIENT, TO_HOST, PROTOCOL, send, listen } from 'arca-command-client/protocol';
import { startBridge } from '../../src/command/bridge.js';
import { configure } from '../../src/command/config.js';

import { settings, notice } from './bridge-mocks.js';

export { settings, notice };

/** 메시지가 오가게 기다린다 (클라이언트의 gate·Promise 응답) */
export const tick = () => new Promise((r) => setTimeout(r, 0));

let seq = 0;

export function useBridgeHarness() {
  /** @type {AbortController[]} */
  let hosts = [];
  /** @type {ReturnType<typeof createClient>[]} */
  let clients = [];
  let dark = false;

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    configure({ isDark: () => dark, hostAttribute: 'data-arca-command' });
  });

  afterEach(() => {
    for (const c of clients) c.close();
    for (const ac of hosts) ac.abort();
    clients = [];
    hosts = [];
    dark = false;
    settings.scripts.length = 0;
    settings.opened.length = 0;
    settings.refreshes = 0;
    notice.entries = [];
    localStorage.clear();
    vi.restoreAllMocks();
  });

  return {
    /** 사이트 테마를 바꾼다 (호스트의 isDark) @param {boolean} v */
    setDark(v) {
      dark = v;
    },

    /**
     * 호스트를 띄운다
     * @param {{ services?: Record<string, any>, info?: Record<string, unknown>, onMismatch?: any }} [opts]
     */
    host({ services = {}, info = { page: { type: 'write', channel: 'test', articleId: null } }, onMismatch } = {}) {
      const ac = new AbortController();
      hosts.push(ac);
      const bridge = startBridge({ info, services, onMismatch, signal: ac.signal });
      return { ...bridge, ac, stop: () => ac.abort() };
    },

    /**
     * 클라이언트를 띄운다. id가 없으면 겹치지 않게 만든다
     * @param {Partial<import('arca-command-client').ScriptInfo>} [info]
     * @param {Parameters<typeof createClient>[1]} [options] createClient의 옵션 (storage·common 등)
     */
    client(info = {}, options = {}) {
      seq += 1;
      const c = createClient({ id: `test-${seq}`, name: `테스트 ${seq}`, version: '1.0.0', ...info }, options);
      clients.push(c);
      return c;
    },

    /** 페이지 스크립트처럼 날 메시지를 보낸다 */
    raw: {
      toHost: (msg) => send(TO_HOST, msg),
      toClient: (msg) => send(TO_CLIENT, msg),
      /** 그 쪽으로 가는 메시지를 모은다 @param {string} type */
      record(type) {
        /** @type {any[]} */
        const got = [];
        const ac = new AbortController();
        hosts.push(ac);
        listen(type, (m) => got.push(m), ac.signal);
        return got;
      },
    },
  };
}

export { TO_CLIENT, TO_HOST, PROTOCOL };
