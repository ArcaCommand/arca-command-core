import { error, log } from '../platform/log.js';
import { PROTOCOL, TO_HOST, TO_CLIENT, send, listen, errorText, fromWire } from 'arca-command-client/protocol';
import { getConfig } from './config.js';
import { registerCommand } from './registry.js';
import { registerSettings, openSettings, refreshSettings } from './settings/index.js';

/**
 * 호스트 쪽 다리. 다른 스크립트(클라이언트, command-client/)가 메시지로 보낸 명령어·설정 탭을 엔진에 등록하고,
 * 엔진이 그 콜백(suggest·enter·pick·run·picture, 설정 값 바꾸기)을 부르면 메시지로 클라이언트에 묻는다.
 * 클라이언트가 부르는 호스트 기능(알림·그림 올리기 등)은 startCommands의 services로 받는다(엔진은 사이트를 모른다).
 * 규약은 command-client/protocol.js에 있다.
 *
 * @typedef {(args: any, ctx: { progress: (v: unknown) => void, signal: AbortSignal }) => unknown} Service
 *
 * @param {{ info: Record<string, unknown>, services: Record<string, Service>, onMismatch?: (client: { name: string, version: string }, protocol: number) => void, signal: AbortSignal }} options
 *   info: ready에 실어 보낼 것 (page 등. dark·hostAttribute·services 이름은 엔진이 붙인다)
 *   onMismatch: 규약 버전이 다른 스크립트가 hello를 보냈을 때 (잇지 않는다. 사용자에게 알릴 때 쓴다)
 * @returns {{ themeChanged: () => void }} themeChanged: 사이트 테마가 바뀌면 부른다 (클라이언트의 isDark를 맞춘다)
 */
export function startBridge({ info, services, onMismatch, signal }) {
  const me = Math.random().toString(36).slice(2, 10);

  /**
   * @typedef {object} Client
   * @property {{ id: string, name: string, version: string }} info
   * @property {Map<string, AbortController>} regs  등록한 것 (키 → 정리 신호)
   * @property {Map<string, { refresh?: () => void, setState?: (s: any) => void }>} handles
   * @property {Map<number, AbortController>} calls  이 클라이언트가 부른 호스트 기능 (취소용)
   */
  /** @type {Map<string, Client>} */
  const clients = new Map();
  /** 클라이언트에 부른 것 @type {Map<number, { client: string, resolve: (v: any) => void, reject: (e: Error) => void }>} */
  const pending = new Map();
  let nextCall = 0;

  const post = (msg) => send(TO_CLIENT, { ...msg, h: me });
  const readyInfo = () => ({ ...info, dark: getConfig().isDark(), hostAttribute: getConfig().hostAttribute, services: Object.keys(services) });

  /** @param {string} id */
  function clientOf(id) {
    let c = clients.get(id);
    if (!c) {
      c = { info: { id, name: id, version: '' }, regs: new Map(), handles: new Map(), calls: new Map() };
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
    for (const [n, p] of pending) {
      if (p.client !== id) continue;
      pending.delete(n);
      p.reject(new Error('스크립트가 정리되었습니다'));
    }
  }

  /**
   * 클라이언트에 등록한 것의 콜백을 부른다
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
      items: Array.isArray(s.items) ? s.items : [],
      placeLabels: s.placeLabels,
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

  /** 클라이언트가 부른 호스트 기능 @param {Client} c @param {string} id @param {any} msg */
  function serve(c, id, { n, m, a }) {
    const reply = (ok, v) => {
      c.calls.delete(n);
      if (!signal.aborted) post(ok ? { t: 'reply', to: id, n, ok, v } : { t: 'reply', to: id, n, ok, e: errorText(v) });
    };
    const fn = Object.hasOwn(services, m) ? services[m] : null;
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
          error(`규약 버전이 다른 스크립트: ${who.name} ${who.version} (그 스크립트 ${msg.p}, 아카커맨드 ${PROTOCOL})`);
          // 그 스크립트에 이 버전을 알린다 (그쪽도 잇지 않고 안내한다). 등록은 받지 않는다
          post({ t: 'ready', to: id, p: PROTOCOL, info: readyInfo() });
          onMismatch?.(who, Number(msg.p));
          return;
        }
        const c = clientOf(id);
        if (msg.info && typeof msg.info === 'object') c.info = { ...c.info, ...msg.info };
        log(`스크립트 연결: ${c.info.name} ${c.info.version}`);
        post({ t: 'ready', to: id, p: PROTOCOL, info: readyInfo() });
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
        return;
      }
      case 'state':
        clients.get(id)?.handles.get(String(msg.k))?.setState?.(msg.state);
        return;
      case 'uncommand':
      case 'unsettings': {
        const c = clients.get(id);
        if (c) unregister(c, String(msg.k));
        return;
      }
      case 'openSettings':
        openSettings(typeof msg.id === 'string' ? msg.id : undefined);
        return;
      case 'call':
        serve(clientOf(id), id, msg);
        return;
      case 'cancel':
        clients.get(id)?.calls.get(msg.n)?.abort();
        return;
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

/** 엔진의 입력 칸 문맥에서 메시지로 보낼 것만 @param {import('./registry.js').FieldContext} ctx */
const wireContext = (ctx) => ({ name: ctx.name, args: ctx.args, flags: ctx.flags, rich: ctx.rich, ctrl: ctx.ctrl, text: ctx.text });
