/* global __DEBUG_BUILD__ */
import { error, log } from '../platform/log.js';
import {
  PROTOCOL, TO_HOST, TO_CLIENT, LIBRARY_SERVICE, send, listen, errorText, fromWire, serviceScript, parseVersion, versionText, satisfies,
} from 'arca-command-client/protocol';
import { getConfig } from './config.js';
import { registerCommand } from './registry.js';
import { registerSettings, openSettings, refreshSettings, setConnections } from './settings/index.js';
import { LibraryNotice } from './library-notice.js';

/**
 * 호스트 쪽 다리. 다른 스크립트(클라이언트, command-client/)가 메시지로 보낸 명령어·설정 탭을 엔진에 등록하고,
 * 엔진이 그 콜백(suggest·enter·pick·run·picture, 설정 값 바꾸기)을 호출하면 메시지로 클라이언트에 묻는다.
 * 클라이언트가 호출하는 호스트 서비스(토스트·이미지 업로드 등)는 startCommands의 services로 받는다(엔진은 사이트를 모른다).
 * 프로토콜은 command-client/protocol.js에 있다.
 *
 * 라이브러리(스크립트끼리 주고받는 서비스)도 여기서 연결한다. 클라이언트끼리 바로 주고받지 않고 늘 이곳을 거친다:
 * - provide: 이름 앞부분이 그 스크립트 id(hello의 info.id)와 같고, 아직 다른 스크립트가 제공하지 않은 이름만 받는다 (먼저 등록한 쪽이 주인)
 * - use: 그 이름의 상태(ready·missing·version)를 바뀔 때마다 알린다. 버전은 caret 규칙(protocol.js의 satisfies)
 * - invoke: 제공 쪽에 call로 넘기고 응답을 호출한 쪽에 돌려준다. 제공 쪽이 사라지면 넘긴 것을 모두 거절한다
 * - 스크립트가 info.requires에 적은 라이브러리가 없거나 버전이 맞지 않으면 안내 배너(library-notice.js)와 설정 화면에 알린다
 *
 * 설정 화면의 정보 뷰에는 이어진 스크립트와, 메시지 프로토콜 버전이 달라 연결하지 않은 스크립트를 알린다(setConnections).
 *
 * @typedef {(args: any, ctx: { progress: (v: unknown) => void, signal: AbortSignal }) => unknown} Service
 *
 * @param {{ info: Record<string, unknown>, services: Record<string, Service>, onMismatch?: (client: { name: string, version: string }, protocol: number) => void, signal: AbortSignal }} options
 *   info: ready에 실어 보낼 것 (page 등. dark·hostAttribute·services 이름은 엔진이 붙인다)
 *   onMismatch: 프로토콜 버전이 다른 스크립트가 hello를 보냈을 때 (연결하지 않는다. 사용자에게 알릴 때 쓴다)
 * @returns {{ themeChanged: () => void }} themeChanged: 사이트 테마가 바뀌면 호출한다 (클라이언트의 isDark를 맞춘다)
 */
export function startBridge({ info, services, onMismatch, signal }) {
  const me = Math.random().toString(36).slice(2, 10);

  /**
   * @typedef {object} Client
   * @property {{ id: string, name: string, version: string }} info
   * @property {Map<string, AbortController>} regs  등록한 것 (키 → 정리 신호)
   * @property {Map<string, { refresh?: () => void, setState?: (s: any) => void }>} handles
   * @property {Map<number, AbortController>} calls  이 클라이언트가 호출한 호스트 서비스 (취소용)
   * @property {boolean} hello  hello를 받았는지 (info를 안다)
   * @property {number} since   hello를 받은 때 (안내를 띄우기 전에 조금 기다린다)
   * @property {Map<string, string>} provides  제공한 서비스 (키 → 이름)
   * @property {Map<string, { name: string, version?: string }>} uses  받아 보는 서비스 (키 → 이름·필요한 버전)
   * @property {Map<number, number>} invokes  호출한 서비스 (이 클라이언트의 번호 → 제공 쪽에 넘긴 번호)
   * @property {AbortController | null} libraryTab  설정 탭이 없을 때 라이브러리를 보이려고 만든 탭
   */
  /** @type {Map<string, Client>} */
  const clients = new Map();
  /** 클라이언트에 호출한 것 (k: 제공한 서비스를 호출한 것이면 그 등록 키) @type {Map<number, { client: string, k?: string, resolve: (v: any) => void, reject: (e: Error) => void }>} */
  const pending = new Map();
  let nextCall = 0;

  /** 제공 중인 서비스 (이름 → 제공한 클라이언트) @type {Map<string, { client: string, k: string, version: string, description: string }>} */
  const providers = new Map();

  /**
   * 메시지 프로토콜 버전이 달라 연결하지 않은 스크립트 (설정 화면의 정보 보기에만 보인다). 그런 스크립트는 bye를 보내지 않으므로 페이지가 바뀔 때까지 둔다
   * @type {Map<string, { id: string, name: string, version: string, protocol: number }>}
   */
  const incompatible = new Map();

  /** 정보 보기의 스크립트 목록 @returns {import('./settings/index.js').Connection[]} */
  const connections = () => [
    ...[...clients.values()]
      .filter((c) => c.hello)
      .map((c) => ({
        id: c.info.id,
        name: c.info.name,
        version: c.info.version,
        protocol: PROTOCOL,
        compatible: true,
        commands: [...c.handles.values()].filter((h) => !('script' in h)).length,
      })),
    ...[...incompatible.values()].map((x) => ({ ...x, compatible: false, commands: 0 })),
  ];
  setConnections(connections);

  // 디버그 빌드: 옛 아카커맨드를 모킹한다 (사이트 localStorage `arca-command:debug-hide-service`에 숨길 기능 이름, 쉼표로)
  /** @type {Set<string>} */
  const hidden = new Set();
  if (__DEBUG_BUILD__) {
    try {
      for (const x of (localStorage.getItem('arca-command:debug-hide-service') ?? '').split(',')) if (x.trim()) hidden.add(x.trim());
    } catch {
      // localStorage를 못 쓰면 숨기지 않는다
    }
    if (hidden.size) log(`디버그: 숨긴 기능 ${[...hidden].join(', ')}`);
  }
  const libraryOn = !hidden.has(LIBRARY_SERVICE);

  const post = (msg) => send(TO_CLIENT, { ...msg, h: me });
  const readyInfo = () => ({
    ...info,
    dark: getConfig().isDark(),
    hostAttribute: getConfig().hostAttribute,
    services: [...Object.keys(services), LIBRARY_SERVICE].filter((x) => !hidden.has(x)),
  });
  const notice = new LibraryNotice(signal);

  /** @param {string} id */
  function clientOf(id) {
    let c = clients.get(id);
    if (!c) {
      c = {
        info: { id, name: id, version: '' },
        regs: new Map(),
        handles: new Map(),
        calls: new Map(),
        hello: false,
        since: 0,
        provides: new Map(),
        uses: new Map(),
        invokes: new Map(),
        libraryTab: null,
      };
      clients.set(id, c);
    }
    return c;
  }

  /** @param {string} id */
  function drop(id) {
    const c = clients.get(id);
    if (!c) return;
    clients.delete(id);
    for (const ac of c.regs.values()) ac.abort();
    for (const ac of c.calls.values()) ac.abort();
    c.libraryTab?.abort();
    for (const n of c.invokes.values()) cancelForward(n);
    for (const [n, p] of pending) {
      if (p.client !== id) continue;
      pending.delete(n);
      p.reject(new Error('스크립트가 정리되었습니다'));
    }
    const names = [...c.provides.values()];
    for (const name of names) if (providers.get(name)?.client === id) providers.delete(name);
    for (const name of names) notifyUsers(name);
    libraryChanged();
    refreshSettings();
  }

  // ── 라이브러리 ──

  /**
   * 서비스 상태. 필요한 버전을 채우지 못하면 version
   * @param {string} name @param {string} [want] @returns {import('arca-command-client/protocol').ServiceState}
   */
  function stateOf(name, want) {
    const p = providers.get(name);
    const c = p && clients.get(p.client);
    if (!p || !c) return { status: 'missing' };
    const provider = { id: c.info.id, name: c.info.name, version: c.info.version };
    return { status: satisfies(p.version, want) ? 'ready' : 'version', version: p.version, provider };
  }

  /** 그 서비스를 받아 보는 클라이언트에 지금 상태를 알린다 @param {string} name */
  function notifyUsers(name) {
    if (signal.aborted) return;
    for (const [id, c] of clients) {
      for (const [k, u] of c.uses) if (u.name === name) post({ t: 'service', to: id, k, state: stateOf(name, u.version) });
    }
  }

  /** 제공 쪽에 넘긴 호출을 거둔다 (호출한 쪽이 취소했거나 사라졌을 때) @param {number} n 제공 쪽에 넘긴 번호 */
  function cancelForward(n) {
    const p = pending.get(n);
    if (!p) return;
    pending.delete(n);
    if (!signal.aborted && clients.has(p.client)) post({ t: 'cancel', to: p.client, n });
  }

  /** 제공 쪽 등록 하나를 거둔다 @param {Client} c @param {string} id @param {string} k */
  function unprovide(c, id, k) {
    const name = c.provides.get(k);
    if (!name) return;
    c.provides.delete(k);
    const p = providers.get(name);
    if (p?.client !== id || p.k !== k) return;
    providers.delete(name);
    for (const [n, x] of pending) {
      if (x.client !== id || x.k !== k) continue;
      pending.delete(n);
      x.reject(new Error(`${name}을(를) 제공하던 스크립트가 거뒀습니다`));
    }
    notifyUsers(name);
    libraryChanged();
  }

  /** @param {Client} c @param {string} id @param {any} msg */
  function provide(c, id, msg) {
    const k = String(msg.k);
    const name = String(msg.name);
    const refuse = (/** @type {string} */ e) => {
      error(`라이브러리를 받지 않음: ${c.info.name} ${name} (${e})`);
      post({ t: 'unprovided', to: id, k, e });
    };
    if (!c.hello) return refuse('hello를 먼저 보내야 합니다');
    if (serviceScript(name) !== c.info.id) return refuse(`이름은 '${c.info.id}/<서비스>'여야 합니다`);
    if (!parseVersion(msg.version)) return refuse(`버전이 틀렸습니다: ${msg.version}`);
    const cur = providers.get(name);
    // 먼저 등록한 스크립트가 살아 있는 동안은 다른 등록(다른 스크립트·같은 스크립트의 다른 키)을 받지 않는다
    if (cur && clients.has(cur.client) && !(cur.client === id && cur.k === k)) {
      const owner = clients.get(cur.client)?.info.name ?? cur.client;
      return refuse(`이미 ${owner}이(가) 제공하고 있습니다`);
    }
    providers.set(name, {
      client: id,
      k,
      version: versionText(msg.version),
      description: typeof msg.description === 'string' ? msg.description.slice(0, 300) : '',
    });
    c.provides.set(k, name);
    log(`라이브러리 제공: ${c.info.name} ${name} v${versionText(msg.version)}`);
    notifyUsers(name);
    libraryChanged();
  }

  /** 호출한 쪽의 invoke를 제공 쪽에 넘긴다 @param {Client} c @param {string} id @param {any} msg */
  function invoke(c, id, { n, name, method, a }) {
    const reply = (ok, v) => {
      c.invokes.delete(n);
      if (!signal.aborted && clients.has(id)) post(ok ? { t: 'reply', to: id, n, ok, v } : { t: 'reply', to: id, n, ok, e: errorText(v) });
    };
    const p = providers.get(String(name));
    if (!p || !clients.has(p.client)) {
      reply(false, new Error(`${name}을(를) 제공하는 스크립트가 없습니다`));
      return;
    }
    const n2 = ++nextCall;
    c.invokes.set(n, n2);
    pending.set(n2, { client: p.client, k: p.k, resolve: (v) => reply(true, v), reject: (e) => reply(false, e) });
    const from = { id: c.info.id, name: c.info.name };
    post({ t: 'call', to: p.client, n: n2, m: 'provide', k: p.k, a: { method: String(method), args: Array.isArray(a) ? a : [], from } });
  }

  /**
   * 스크립트가 info.requires에 적은 것 (모양을 확인한다. 설치 주소는 http·https만)
   * @param {Client} c @returns {{ service: string, version?: string, name: string, installUrl?: string }[]}
   */
  function requirementsOf(c) {
    const list = Array.isArray(c.info.requires) ? c.info.requires : [];
    return list.flatMap((r) => {
      if (!r || typeof r !== 'object' || !serviceScript(r.service)) return [];
      const version = r.version != null && parseVersion(r.version) ? versionText(r.version) : undefined;
      const url = typeof r.installUrl === 'string' && /^https?:\/\//.test(r.installUrl) ? r.installUrl : undefined;
      return [{ service: r.service, version, name: typeof r.name === 'string' && r.name ? r.name : r.service, installUrl: url }];
    });
  }

  /** 설정 화면의 `라이브러리` 항목 @param {string} id @returns {import('./settings/index.js').LibraryInfo | null} */
  function libraryInfo(id) {
    const c = clients.get(id);
    if (!c || !libraryOn) return null;
    const provides =[...c.provides.values()]
      .filter((name) => providers.get(name)?.client === id)
      .map((name) => {
        const p = /** @type {NonNullable<ReturnType<typeof providers.get>>} */ (providers.get(name));
        const users = [...clients.entries()]
          .filter(([uid, u]) => uid !== id && [...u.uses.values()].some((x) => x.name === name))
          .map(([, u]) => ({ id: u.info.id, name: u.info.name }));
        return { name, version: p.version, description: p.description, users };
      });
    const required = requirementsOf(c);
    const optional = [...c.uses.values()]
      .filter((u) => !required.some((r) => r.service === u.name))
      .filter((u, i, all) => all.findIndex((x) => x.name === u.name) === i)
      .map((u) => ({ service: u.name, version: u.version, name: u.name, optional: true }));
    const requires = [...required, ...optional].map((r) => {
      const st = stateOf(r.service, r.version);
      return { ...r, status: st.status, have: st.version, provider: st.provider && { id: st.provider.id, name: st.provider.name } };
    });
    return { provides, requires };
  }

  /**
   * 라이브러리 상황이 바뀌었다: 설정 화면을 리렌더하고, 설정 탭이 없는 스크립트의 라이브러리 탭을 맞추고, 안내 배너를 맞춘다
   */
  function libraryChanged() {
    // 라이브러리를 숨겼으면(디버그: 옛 아카커맨드 모킹) 옛 판처럼 아무것도 보이지 않는다
    if (signal.aborted || !libraryOn) return;
    for (const [id, c] of clients) {
      const hasTab = [...c.handles.values()].some((h) => 'script' in h);
      const info = libraryInfo(id);
      const needs = !!info && (info.provides.length > 0 || info.requires.length > 0);
      if (!hasTab && needs && !c.libraryTab) {
        c.libraryTab = new AbortController();
        registerSettings(libraryTab(id, c), c.libraryTab.signal);
      } else if ((hasTab || !needs) && c.libraryTab) {
        c.libraryTab.abort();
        c.libraryTab = null;
      }
    }
    refreshSettings();
    notice.update(
      [...clients.values()].filter((c) => c.hello).flatMap((c) =>
        requirementsOf(c).map((r) => {
          const st = stateOf(r.service, r.version);
          return { script: c.info.id, scriptName: c.info.name, since: c.since, ...r, status: st.status, have: st.version };
        }),
      ),
    );
  }

  /** 설정 탭이 없는 스크립트(라이브러리만 있는 스크립트 등)의 탭. 기능은 없고 설정 화면의 라이브러리 보기에만 보인다 @param {string} id @param {Client} c */
  function libraryTab(id, c) {
    const nothing = () => {};
    return {
      id: c.info.id,
      name: c.info.name,
      version: c.info.version,
      items: [],
      read: () => ({ enabled: {}, options: {}, custom: {} }),
      setEnabled: nothing,
      setOption: nothing,
      reset: nothing,
      runAction: async () => {},
      libraries: () => libraryInfo(id),
    };
  }

  /**
   * 클라이언트에 등록한 것의 콜백을 호출한다
   * @param {string} client @param {string} m @param {string} k @param {unknown} [a] @returns {Promise<any>}
   */
  function ask(client, m, k, a) {
    if (signal.aborted || !clients.has(client)) return Promise.reject(new Error('스크립트가 없습니다'));
    const n = ++nextCall;
    return new Promise((resolve, reject) => {
      pending.set(n, { client, resolve, reject });
      post({ t: 'call', to: client, n, m, k, a });
    });
  }

  /** 등록 키로 정리 신호를 만든다 (같은 키로 다시 오면 앞의 것을 뺀다) @param {Client} c @param {string} k */
  function slot(c, k) {
    c.regs.get(k)?.abort();
    const ac = new AbortController();
    c.regs.set(k, ac);
    return ac.signal;
  }

  /** @param {Client} c @param {string} k */
  function unregister(c, k) {
    c.regs.get(k)?.abort();
    c.regs.delete(k);
    c.handles.delete(k);
  }

  /** @param {string} id @param {string} k @param {any} d CommandData */
  function proxyCommand(id, k, d) {
    /** @param {string} m @param {unknown} [a] */
    const call = (m, a) => ask(id, m, k, a);
    /** @type {import('./registry.js').CommandDef} */
    const def = {
      name: String(d.name).toLowerCase(),
      aliases: d.aliases,
      places: Array.isArray(d.places) ? d.places : [],
      description: String(d.description ?? ''),
      paletteDescription: d.paletteDescription,
      glyph: d.glyph,
      usage: d.usage,
      args: d.args,
      flags: d.flags,
      optionalArgs: d.optionalArgs,
      noArgs: d.noArgs,
      list: d.list,
      suggest: d.suggest ? (ctx) => call('suggest', ctx) : undefined,
      enter: d.enter === 'call' ? (ctx) => call('enter', wireContext(ctx)) : d.enter,
      pick: d.pick ? (choice, ctx) => call('pick', { choice, ctx: wireContext(ctx) }) : undefined,
      run: d.run ? (x) => call('run', x) : undefined,
      picture: d.picture ? (key) => call('picture', key).then((w) => (w ? fromWire(w) : null)) : undefined,
    };
    return def;
  }

  /** @param {string} id @param {string} k @param {any} s 함수를 뺀 SettingsScript @param {any} initial */
  function proxySettings(id, k, s, initial) {
    let state = initial;
    /** @param {Promise<{ value: any, state: any }>} p */
    const update = (p) =>
      p.then((r) => {
        state = r.state;
        return r.value;
      });
    /** @param {string} m @param {unknown[]} a */
    const call = (m, a) => update(ask(id, `settings.${m}`, k, a));
    /** @type {import('./settings/index.js').SettingsScript} */
    const script = {
      id: String(s.id),
      name: String(s.name),
      version: String(s.version ?? ''),
      items: listOfIds(s.items),
      common: listOfIds(s.common),
      placeLabels: s.placeLabels,
      libraries: () => libraryInfo(id),
      read: () => state,
      setEnabled: (fid, enabled) => call('setEnabled', [fid, enabled]),
      setOption: (fid, key, value) => call('setOption', [fid, key, value]),
      reset: (fid) => call('reset', [fid]),
      runAction: (fid, key) => call('runAction', [fid, key]),
    };
    return {
      script,
      /** @param {any} next */
      setState(next) {
        state = next;
        refreshSettings();
      },
    };
  }

  /** 클라이언트가 호출한 호스트 서비스 @param {Client} c @param {string} id @param {any} msg */
  function serve(c, id, { n, m, a }) {
    const reply = (ok, v) => {
      c.calls.delete(n);
      if (!signal.aborted) post(ok ? { t: 'reply', to: id, n, ok, v } : { t: 'reply', to: id, n, ok, e: errorText(v) });
    };
    const fn = Object.hasOwn(services, m) && !hidden.has(m) ? services[m] : null;
    if (!fn) {
      reply(false, new Error(`없는 기능: ${m}`));
      return;
    }
    const ac = new AbortController();
    c.calls.set(n, ac);
    let result;
    try {
      result = fn(a, { progress: (v) => !ac.signal.aborted && post({ t: 'progress', to: id, n, v }), signal: ac.signal });
    } catch (e) {
      reply(false, e);
      return;
    }
    if (result && typeof (/** @type {any} */ (result).then) === 'function') {
      /** @type {Promise<unknown>} */ (result).then((v) => reply(true, v), (e) => reply(false, e));
    } else {
      reply(true, result);
    }
  }

  listen(
    TO_HOST,
    (msg) => {
      const id = msg.c;
      if (typeof id !== 'string') return;
      try {
        handle(id, msg);
      } catch (e) {
        error(`스크립트 메시지 처리 오류: ${id} ${msg.t}`, e);
      }
    },
    signal,
  );

  /** @param {string} id @param {any} msg */
  function handle(id, msg) {
    switch (msg.t) {
      case 'hello': {
        if (msg.p !== PROTOCOL) {
          const who = { name: String(msg.info?.name ?? id), version: String(msg.info?.version ?? '') };
          const sid = typeof msg.info?.id === 'string' && msg.info.id ? msg.info.id : id;
          // 같은 스크립트가 다시 뜨면(새 인스턴스) 앞의 것을 지운다
          for (const [k, x] of incompatible) if (x.id === sid) incompatible.delete(k);
          incompatible.set(id, { id: sid, ...who, protocol: Number(msg.p) || 0 });
          refreshSettings();
          error(`프로토콜 버전이 다른 스크립트: ${who.name} ${who.version} (그 스크립트 ${msg.p}, 아카커맨드 ${PROTOCOL})`);
          // 그 스크립트에 이 버전을 알린다 (그쪽도 연결하지 않고 안내한다). 등록은 받지 않는다
          post({ t: 'ready', to: id, p: PROTOCOL, info: readyInfo() });
          onMismatch?.(who, Number(msg.p));
          return;
        }
        const c = clientOf(id);
        for (const [k, x] of incompatible) if (k === id || x.id === msg.info?.id) incompatible.delete(k);
        if (msg.info && typeof msg.info === 'object') {
          const i = msg.info;
          c.info = {
            ...c.info,
            ...i,
            id: typeof i.id === 'string' && i.id ? i.id : c.info.id,
            name: typeof i.name === 'string' && i.name ? i.name : c.info.name,
            version: String(i.version ?? c.info.version),
          };
        }
        if (!c.hello) c.since = Date.now();
        c.hello = true;
        log(`스크립트 연결: ${c.info.name} ${c.info.version}`);
        post({ t: 'ready', to: id, p: PROTOCOL, info: readyInfo() });
        libraryChanged();
        return;
      }
      case 'bye':
        drop(id);
        return;
      case 'command': {
        const c = clientOf(id);
        const k = String(msg.k);
        const sig = slot(c, k);
        c.handles.set(k, registerCommand(proxyCommand(id, k, msg.def), sig));
        refreshSettings();
        return;
      }
      case 'refresh':
        clients.get(id)?.handles.get(String(msg.k))?.refresh?.();
        return;
      case 'settings': {
        const c = clientOf(id);
        const k = String(msg.k);
        const sig = slot(c, k);
        const proxy = proxySettings(id, k, msg.script, msg.state);
        c.handles.set(k, proxy);
        registerSettings(proxy.script, sig);
        libraryChanged();
        return;
      }
      case 'state':
        clients.get(id)?.handles.get(String(msg.k))?.setState?.(msg.state);
        return;
      case 'uncommand':
      case 'unsettings': {
        const c = clients.get(id);
        if (c) unregister(c, String(msg.k));
        if (msg.t === 'unsettings') libraryChanged();
        refreshSettings();
        return;
      }
      case 'provide':
        if (libraryOn) provide(clientOf(id), id, msg);
        return;
      case 'unprovide': {
        const c = clients.get(id);
        if (libraryOn && c) unprovide(c, id, String(msg.k));
        return;
      }
      case 'use': {
        if (!libraryOn || typeof msg.name !== 'string' || !serviceScript(msg.name)) return;
        const c = clientOf(id);
        const k = String(msg.k);
        const version = msg.version != null && parseVersion(msg.version) ? versionText(msg.version) : undefined;
        c.uses.set(k, { name: msg.name, version });
        post({ t: 'service', to: id, k, state: stateOf(msg.name, version) });
        libraryChanged();
        return;
      }
      case 'unuse': {
        const c = clients.get(id);
        if (c?.uses.delete(String(msg.k))) libraryChanged();
        return;
      }
      case 'invoke':
        if (libraryOn && typeof msg.n === 'number') invoke(clientOf(id), id, msg);
        return;
      case 'openSettings':
        openSettings(typeof msg.id === 'string' ? msg.id : undefined);
        return;
      case 'call':
        serve(clientOf(id), id, msg);
        return;
      case 'cancel': {
        const c = clients.get(id);
        c?.calls.get(msg.n)?.abort();
        // 호출한 서비스를 취소했으면 제공 쪽에 알린다
        const n2 = c?.invokes.get(msg.n);
        if (c && n2 !== undefined) {
          c.invokes.delete(msg.n);
          cancelForward(n2);
        }
        return;
      }
      case 'reply': {
        const p = pending.get(msg.n);
        if (!p || p.client !== id) return;
        pending.delete(msg.n);
        if (msg.ok) p.resolve(msg.v);
        else p.reject(new Error(msg.e));
        return;
      }
      default:
    }
  }

  // 먼저 떠 있던 클라이언트에 알린다. 클라이언트는 hello와 등록한 것을 보낸다
  post({ t: 'ready', p: PROTOCOL, info: readyInfo() });

  signal.addEventListener(
    'abort',
    () => {
      for (const id of [...clients.keys()]) drop(id);
      setConnections(() => []);
      send(TO_CLIENT, { t: 'bye', h: me });
    },
    { once: true },
  );

  return {
    themeChanged() {
      if (!signal.aborted) post({ t: 'theme', dark: getConfig().isDark() });
    },
  };
}

/** 엔진의 입력 필드 문맥에서 메시지로 보낼 것만 @param {import('./registry.js').FieldContext} ctx */
const wireContext = (ctx) => ({ name: ctx.name, args: ctx.args, flags: ctx.flags, rich: ctx.rich, ctrl: ctx.ctrl, text: ctx.text });

/** 메시지로 받은 설정 항목 목록에서 글자 id가 있는 것만 (모양을 믿지 않는다) @param {unknown} list @returns {any[]} */
const listOfIds = (list) =>
  Array.isArray(list) ? list.filter((x) => x && typeof x === 'object' && typeof x.id === 'string' && x.id) : [];
