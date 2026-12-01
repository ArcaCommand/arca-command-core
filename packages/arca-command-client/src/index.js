import { PROTOCOL, TO_HOST, TO_CLIENT, PAGE, send, listen, errorText, toWire } from './protocol.js';

/**
 * 아카커맨드 클라이언트. 아카커맨드(명령어 엔진을 가진 스크립트)에 명령어·설정 탭을 등록하고, 아카커맨드가 아는 것
 * (페이지 종류·사이트 테마·그림 올리기·알림)을 받아 쓴다. 다른 스크립트(서드파티 포함)는 이 폴더만 가져다 쓴다.
 * 이 폴더 밖은 import하지 않는다(따로 패키지로 배포한다).
 *
 * 스크립트 사이에는 함수를 넘길 수 없어서, 등록한 정의의 함수(suggest·enter·pick·run 등)는 이쪽에 두고
 * 아카커맨드가 메시지로 부른다(protocol.js). 그래서 후보(Candidate)·결과(Result)·value는 JSON으로 옮길 수 있는 값이어야 한다.
 *
 * 아카커맨드가 늦게 떠도, 다시 떠도(개발 중 HMR) 등록한 것을 다시 보낸다. 아카커맨드가 없으면 ready가 끝나지 않는다.
 */

export { PAGE };

/**
 * @typedef {'body' | 'comment' | 'palette'} Place
 *
 * @typedef {object} CommandDef  명령어 정의. 규격은 아카커맨드의 command/registry.js CommandDef와 같고, 아래만 다르다.
 *   - suggest는 Promise를 돌려줘도 된다
 *   - enter 함수와 pick의 ctx는 FieldContext(아래)다
 *   - 후보의 picture는 그림을 찾을 글자(예: 사진 주소)이고, 그림은 정의의 picture(key)가 준다
 * @property {string} name
 * @property {string[]} [aliases]
 * @property {Place[]} places
 * @property {string} description
 * @property {string} [paletteDescription]
 * @property {string} [glyph]
 * @property {string} [usage]
 * @property {{ label: string, type?: string }} [args]
 * @property {{ key: string, description: string, value?: string }[]} [flags]
 * @property {boolean} [optionalArgs]
 * @property {boolean} [noArgs]
 * @property {{ title?: string, placeholder?: string, empty?: string, verb?: string, ctrlEnter?: string }} [list]
 * @property {(ctx: { args: string, flags: Record<string, true | string>, view: 'list' | 'grid' | 'palette' }) => SuggestResult | Promise<SuggestResult>} [suggest]
 * @property {'list' | 'grid' | ((ctx: FieldContext) => Result)} [enter]
 * @property {(choice: Candidate, ctx: FieldContext) => Result} [pick]
 * @property {(ctx: { args: string, flags: Record<string, true | string>, choice?: Candidate }) => void | Promise<void>} [run]
 * @property {(key: string) => Promise<Blob | null>} [picture]  후보의 picture 글자로 그림(JPEG·PNG 등)을 준다
 *
 * @typedef {Candidate[] | { groups: { name: string, candidates: Candidate[] }[] } | { hint: string }} SuggestResult
 *
 * @typedef {object} Candidate
 * @property {string} label
 * @property {string} [title]
 * @property {string} [detail]
 * @property {string} [chip]
 * @property {[number, number] | null} [hit]
 * @property {string} [glyph]
 * @property {string} [picture]  그림을 찾을 글자. 정의의 picture(key)로 받아 glyph 대신 그린다 (받기 전·없으면 glyph)
 * @property {unknown} value     JSON으로 옮길 수 있는 값
 * @property {Candidate[]} [options]
 *
 * @typedef {void | { write: string | { html: string, text: string } } | { remove: true } | { open: 'list' | 'grid' }} ResultValue
 * @typedef {ResultValue | Promise<ResultValue>} Result
 *
 * @typedef {object} FieldContext
 * @property {string} name   친 이름 (별명일 수도 있다)
 * @property {string} args
 * @property {Record<string, true | string>} flags
 * @property {boolean} rich  HTML을 넣을 수 있는 칸인지
 * @property {boolean} ctrl  Ctrl+Enter로 골랐는지
 * @property {string} text   명령어 글자 (`/`부터 커서까지)
 * @property {() => CommandTarget | null} target
 *   입력 칸을 직접 다룰 때만: 명령어 글자의 자리. 부른 그때(동기)의 커서로 찾는다. 커서가 옮겨졌으면 null
 *
 * @typedef {object} CommandTarget  명령어 글자의 자리 (페이지 DOM은 스크립트끼리 함께 본다)
 * @property {HTMLElement} field  입력 칸 (본문 contenteditable 또는 댓글창 textarea)
 * @property {Node} node          글자가 든 노드 (본문은 텍스트 노드, 댓글창은 textarea)
 * @property {number} start       `/` 위치
 * @property {number} end         명령어 끝 위치
 * @property {() => boolean} intact  명령어 글자가 아직 그 자리에 그대로 있는지
 * @property {() => boolean} remove  명령어 글자를 지운다 (그대로일 때만, 실행 취소 가능)
 * @property {() => void} caretToEnd 포커스를 돌려주고 커서를 명령어 뒤로 (글자가 바뀌었으면 포커스만)
 *
 * @typedef {object} SettingsScript  설정 탭 하나. 규격은 아카커맨드의 command/settings/index.js SettingsScript와 같다
 * @property {string} id
 * @property {string} name
 * @property {string} version
 * @property {object[]} items
 * @property {Record<string, { label: string, title: string }>} [placeLabels]
 * @property {() => { enabled: Record<string, boolean>, options: Record<string, Record<string, unknown>>, custom: Record<string, boolean> }} read
 * @property {(id: string, enabled: boolean) => void | Promise<void>} setEnabled
 * @property {(id: string, key: string, value: unknown) => void | Promise<void>} setOption
 * @property {(id?: string) => void | Promise<void>} reset
 * @property {(id: string, key: string) => Promise<string | void>} runAction
 *
 * @typedef {object} HostInfo
 * @property {{ type: string, channel: string | null, articleId: string | null }} page
 * @property {boolean} dark
 * @property {string} hostAttribute
 * @property {string[]} [services]  호스트가 가진 기능 (toast·upload 등). 없으면(옛 아카커맨드) 모두 있는 것으로 본다
 *
 * 아카커맨드와 이어진 상태
 * - waiting: 아직 아카커맨드를 만나지 못했다 (없거나 늦게 뜬다, HMR로 다시 뜨는 중)
 * - ready: 이어졌다
 * - mismatch: 아카커맨드는 있지만 규약 버전이 달라 잇지 않았다 (protocol에 두 버전)
 * @typedef {'waiting' | 'ready' | 'mismatch'} Status
 */
export { setupClientMenu } from './menu.js';
export { setupClientNotice, NOTICE_EVENT, ARCA_COMMAND_INSTALL_URL } from './notice.js';
export { THEME_CSS } from './theme.js';

/**
 * @param {{ id: string, name: string, version: string }} info 이 스크립트 (설정 탭과 로그에 보인다)
 * @param {{ gate?: Promise<boolean> }} [options]
 *   gate: 이것이 true로 끝난 뒤에 아카커맨드와 잇기 시작한다 (false면 잇지 않는다). 시험에서 스크립트가 늦게 뜨는 것을 흉내 낼 때 쓴다
 */
export function createClient(info, { gate = Promise.resolve(true) } = {}) {
  const me = `${info.id}#${Math.random().toString(36).slice(2, 10)}`;
  const ac = new AbortController();
  /** 지금 이어진 호스트 id @type {string | null} */
  let hostId = null;
  /** @type {HostInfo | null} */
  let host = null;
  /** @type {Status} */
  let status = 'waiting';
  /** 규약 버전이 다른 아카커맨드를 만났을 때 두 버전 @type {{ host: number, client: number } | null} */
  let mismatch = null;
  /** @type {Set<(s: Status) => void>} */
  const statusListeners = new Set();
  /** @param {Status} next */
  function setStatus(next) {
    if (status === next) return;
    status = next;
    for (const fn of statusListeners) {
      try {
        fn(next);
      } catch (e) {
        console.error(`[${info.name}]`, e);
      }
    }
  }
  /** 없는 기능이라 이미 안내한 것 @type {Set<string>} */
  const warnedMissing = new Set();
  /** @type {(info: HostInfo) => void} */
  let resolveReady = () => {};
  /** @type {Promise<HostInfo>} */
  const ready = new Promise((r) => (resolveReady = r));

  /** 등록한 것 (키 → 정의). 새 호스트를 만나면 모두 다시 보낸다 @type {Map<string, { kind: 'command', def: CommandDef } | { kind: 'settings', script: SettingsScript }>} */
  const regs = new Map();
  let nextKey = 0;
  /** 호스트에 부른 것 @type {Map<number, { resolve: (v: any) => void, reject: (e: Error) => void, onProgress?: (v: any) => void }>} */
  const pending = new Map();
  let nextCall = 0;

  const post = (msg) => send(TO_HOST, { ...msg, c: me });

  /** @param {string} k */
  function announce(k) {
    const r = regs.get(k);
    if (!r || !hostId) return;
    if (r.kind === 'command') post({ t: 'command', k, def: commandData(r.def) });
    else post({ t: 'settings', k, script: settingsData(r.script), state: r.script.read() });
  }

  function disconnect() {
    hostId = null;
    setStatus('waiting');
    for (const p of pending.values()) p.reject(new Error('아카커맨드가 정리되었습니다'));
    pending.clear();
  }

  /** 아카커맨드의 메시지를 받기 시작한다 (gate가 열린 뒤) */
  const startListening = () => listen(
    TO_CLIENT,
    (msg) => {
      if (msg.to && msg.to !== me) return;
      switch (msg.t) {
        case 'ready': {
          if (msg.p !== PROTOCOL) {
            // 규약이 다르면 메시지 모양을 믿을 수 없어 잇지 않는다. 그 호스트에는 hello로 이 스크립트를 알린다(호스트가 안내한다)
            if (mismatch?.host !== msg.p) console.error(`[${info.name}] 아카커맨드 규약 버전이 맞지 않습니다 (아카커맨드 ${msg.p}, 이 스크립트 ${PROTOCOL})`);
            mismatch = { host: Number(msg.p), client: PROTOCOL };
            if (!msg.to && !hostId) post({ t: 'hello', info, p: PROTOCOL });
            if (!hostId) setStatus('mismatch');
            return;
          }
          host = msg.info;
          if (msg.h === hostId) return;
          if (hostId) disconnect();
          hostId = msg.h;
          // 모두에게 알린 ready면 호스트가 아직 이 스크립트를 모른다
          if (!msg.to) post({ t: 'hello', info, p: PROTOCOL });
          for (const k of regs.keys()) announce(k);
          mismatch = null;
          setStatus('ready');
          resolveReady(/** @type {HostInfo} */ (host));
          return;
        }
        case 'theme':
          if (host && msg.h === hostId) host = { ...host, dark: !!msg.dark };
          return;
        case 'bye':
          if (msg.h === hostId) disconnect();
          return;
        case 'call':
          if (msg.h === hostId) answer(msg);
          return;
        case 'reply': {
          const p = pending.get(msg.n);
          if (!p) return;
          pending.delete(msg.n);
          if (msg.ok) p.resolve(msg.v);
          else p.reject(new Error(msg.e));
          return;
        }
        case 'progress':
          pending.get(msg.n)?.onProgress?.(msg.v);
          return;
        default:
      }
    },
    ac.signal,
  );

  /** 호스트가 부른 콜백에 답한다. 동기로 끝나면 동기로 답한다 */
  function answer({ n, m, k, a }) {
    const reply = (ok, v) => post(ok ? { t: 'reply', n, ok, v } : { t: 'reply', n, ok, e: errorText(v) });
    let result;
    try {
      result = callback(regs.get(k), m, a);
    } catch (e) {
      reply(false, e);
      return;
    }
    if (result && typeof result.then === 'function') result.then((v) => reply(true, v), (e) => reply(false, e));
    else reply(true, result);
  }

  /** @returns {any} */
  function callback(r, m, a) {
    if (!r) throw new Error('없는 등록');
    if (r.kind === 'command') {
      const d = r.def;
      if (m === 'suggest') return d.suggest?.(a);
      if (m === 'enter') return typeof d.enter === 'function' ? d.enter(fieldContext(a)) : undefined;
      if (m === 'pick') return d.pick?.(a.choice, fieldContext(a.ctx));
      if (m === 'run') return d.run?.(a);
      if (m === 'picture') return d.picture?.(a).then((blob) => (blob ? toWire(blob) : null));
      throw new Error(`없는 콜백: ${m}`);
    }
    const s = r.script;
    const withState = (v) => Promise.resolve(v).then((x) => ({ value: x, state: s.read() }));
    if (m === 'settings.setEnabled') return withState(s.setEnabled(a[0], a[1]));
    if (m === 'settings.setOption') return withState(s.setOption(a[0], a[1], a[2]));
    if (m === 'settings.reset') return withState(s.reset(a[0]));
    if (m === 'settings.runAction') return withState(s.runAction(a[0], a[1]));
    throw new Error(`없는 콜백: ${m}`);
  }

  /**
   * 호스트 기능을 부른다
   * @param {string} m @param {unknown} [a]
   * @param {{ signal?: AbortSignal, onProgress?: (v: any) => void }} [opts]
   */
  async function call(m, a, { signal, onProgress } = {}) {
    await ready;
    if (!hostId) throw new Error('아카커맨드가 없습니다');
    if (!supports(m)) {
      const text = `아카커맨드를 업데이트해야 쓸 수 있는 기능입니다 (${m})`;
      if (!warnedMissing.has(m)) {
        warnedMissing.add(m);
        console.error(`[${info.name}] ${text}`);
        if (m !== 'toast') fire('toast', { text: `${info.name}: ${text}`, ms: 5000 });
      }
      throw new Error(text);
    }
    signal?.throwIfAborted();
    const n = ++nextCall;
    return new Promise((resolve, reject) => {
      const stop = () => {
        pending.delete(n);
        post({ t: 'cancel', n });
        reject(signal?.reason ?? new Error('취소됨'));
      };
      signal?.addEventListener('abort', stop, { once: true });
      const done = (fn) => (v) => {
        signal?.removeEventListener('abort', stop);
        fn(v);
      };
      pending.set(n, { resolve: done(resolve), reject: done(reject), onProgress });
      post({ t: 'call', n, m, a });
    });
  }

  /** 호스트가 그 기능을 가졌는지. 옛 아카커맨드(services를 알리지 않음)면 모두 있는 것으로 본다 @param {string} m */
  function supports(m) {
    return !host?.services || host.services.includes(m);
  }

  /** 호스트가 없어도 되는 알림 (없거나 그 기능을 모르면 버린다) @param {string} m @param {unknown} [a] */
  function fire(m, a) {
    if (hostId && supports(m)) call(m, a).catch(() => {});
  }

  /**
   * 키로 등록하고 signal이 abort되면 뺀다
   * @param {any} reg @param {AbortSignal} signal @param {string} removeType
   */
  function register(reg, signal, removeType) {
    const k = String(++nextKey);
    if (signal.aborted) return k;
    regs.set(k, reg);
    announce(k);
    signal.addEventListener(
      'abort',
      () => {
        regs.delete(k);
        if (hostId) post({ t: removeType, k });
      },
      { once: true },
    );
    return k;
  }

  // 아카커맨드가 먼저 떠 있으면 ready로 답한다. 없으면 뜰 때 ready를 모두에게 보낸다
  Promise.resolve(gate).then((open) => {
    if (!open || ac.signal.aborted) return;
    startListening();
    post({ t: 'hello', info, p: PROTOCOL });
  });

  return {
    /** 아카커맨드와 처음 이어지면 끝난다 */
    ready,
    /** 이 스크립트 (createClient에 준 것) */
    info,
    /** 아카커맨드와 이어진 상태 (waiting·ready·mismatch) */
    get status() {
      return status;
    },
    /** 규약 버전이 달라 잇지 않았을 때 두 버전, 아니면 null */
    get mismatch() {
      return mismatch;
    },
    /**
     * 이어진 상태가 바뀌면 부른다 (Tampermonkey 메뉴 바꾸기 등)
     * @param {(s: Status) => void} fn @param {AbortSignal} [signal] abort되면 뗀다
     */
    onStatus(fn, signal) {
      statusListeners.add(fn);
      signal?.addEventListener('abort', () => statusListeners.delete(fn), { once: true });
    },
    /** 이어진 아카커맨드가 그 기능(toast·upload·insertHtml·saveUndo 등)을 가졌는지 @param {string} name */
    supports: (name) => !!hostId && supports(name),
    /** 지금 페이지 (ready 뒤에) */
    get page() {
      return host?.page ?? { type: PAGE.OTHER, channel: null, articleId: null };
    },
    /** 사이트가 어두운 테마인지. 화면을 열 때 호스트의 data-theme을 이것으로 정한다 */
    isDark: () => !!host?.dark,
    /**
     * 페이지에 붙이는 화면 호스트에 달 속성 이름. 달아 두면 열려 있는 동안 사이트 테마가 바뀔 때
     * 아카커맨드가 data-theme을 바꿔 준다
     */
    get hostAttribute() {
      return host?.hostAttribute ?? 'data-arca-command';
    },

    /**
     * 명령어를 등록한다
     * @param {CommandDef} def @param {AbortSignal} signal abort되면 뺀다
     * @returns {{ refresh: () => void }} refresh: suggest가 쓰는 데이터가 바뀌었을 때 열린 목록을 다시 맞춘다
     */
    registerCommand(def, signal) {
      const k = register({ kind: 'command', def }, signal, 'uncommand');
      return {
        refresh() {
          if (!signal.aborted && hostId) post({ t: 'refresh', k });
        },
      };
    },

    /**
     * 설정 화면에 이 스크립트의 탭을 등록한다. 값은 이 스크립트가 저장한다
     * @param {SettingsScript} script @param {AbortSignal} signal
     * @returns {{ changed: () => void }} changed: 값이 화면 밖에서 바뀌었을 때(다른 탭 등) 알린다
     */
    registerSettings(script, signal) {
      const k = register({ kind: 'settings', script }, signal, 'unsettings');
      return {
        changed() {
          if (!signal.aborted && hostId) post({ t: 'state', k, state: script.read() });
        },
      };
    },

    /** 설정 화면을 이 스크립트의 탭으로 연다 (설정 탭을 등록하지 않았으면 보던 탭) */
    openSettings() {
      if (!hostId) return;
      const tab = [...regs.values()].find((r) => r.kind === 'settings');
      post({ t: 'openSettings', id: tab?.kind === 'settings' ? tab.script.id : undefined });
    },

    /**
     * 화면 아래 알림 @param {string} text @param {number} [ms] 보일 시간 (0이면 다음 알림까지)
     */
    toast: (text, ms) => fire('toast', { text, ms }),
    removeToast: () => fire('removeToast'),

    /**
     * 글쓰기 에디터 설정대로 그림을 올린다. 장마다 서버 응답({ link, … })을 files 순서대로 돌려준다
     * @param {Blob[]} files
     * @param {{ signal?: AbortSignal, onProgress?: (done: number) => void }} [opts]
     * @returns {Promise<Record<string, string>[]>}
     */
    async upload(files, opts) {
      const wire = await Promise.all(files.map(toWire));
      return call('upload', { files: wire }, opts);
    },

    /** 글쓰기 본문의 지금 커서(선택 영역) 자리에 HTML을 넣는다 (실행 취소 단계도 남긴다) @param {string} html */
    insertHtml: (html) => call('insertHtml', { html }),
    /** 글쓰기 본문에 실행 취소 단계를 남긴다 (본문 DOM을 직접 고치기 전후에) */
    saveUndo: () => fire('saveUndo'),

    /** 이 클라이언트를 정리한다 (등록한 것도 모두 뺀다) */
    close() {
      if (hostId) post({ t: 'bye' });
      disconnect();
      regs.clear();
      statusListeners.clear();
      ac.abort();
    },
  };
}

/** 정의에서 함수를 뺀다 @param {CommandDef} d */
function commandData(d) {
  return {
    name: d.name,
    aliases: d.aliases,
    places: d.places,
    description: d.description,
    paletteDescription: d.paletteDescription,
    glyph: d.glyph,
    usage: d.usage,
    args: d.args,
    flags: d.flags,
    optionalArgs: d.optionalArgs,
    noArgs: d.noArgs,
    list: d.list,
    suggest: !!d.suggest,
    enter: typeof d.enter === 'function' ? 'call' : d.enter,
    pick: !!d.pick,
    run: !!d.run,
    picture: !!d.picture,
  };
}

/** @param {SettingsScript} s */
function settingsData(s) {
  return { id: s.id, name: s.name, version: s.version, items: s.items, placeLabels: s.placeLabels };
}

/**
 * 호스트가 준 입력 칸 문맥에 명령어 글자의 자리를 찾는 함수를 붙인다
 * @param {{ name: string, args: string, flags: Record<string, true | string>, rich: boolean, ctrl: boolean, text: string }} a
 * @returns {FieldContext}
 */
function fieldContext(a) {
  return { ...a, target: () => findTarget(a.text) };
}

/** 지금 커서 바로 앞이 text인 자리 @param {string} text @returns {CommandTarget | null} */
function findTarget(text) {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  if (active instanceof HTMLTextAreaElement) {
    const ta = active;
    const end = ta.selectionEnd;
    const start = end - text.length;
    if (ta.selectionStart !== end || start < 0 || ta.value.slice(start, end) !== text) return null;
    const intact = () => ta.isConnected && ta.value.slice(start, end) === text;
    return {
      field: ta,
      node: ta,
      start,
      end,
      intact,
      remove() {
        if (!intact()) return false;
        ta.focus();
        ta.setSelectionRange(start, end);
        if (!document.execCommand('insertText', false, '')) {
          ta.setRangeText('', start, end, 'end');
          ta.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
        }
        return true;
      },
      caretToEnd() {
        ta.focus();
        if (intact()) ta.setSelectionRange(end, end);
      },
    };
  }
  const sel = getSelection();
  const node = sel?.focusNode;
  if (!sel || !sel.isCollapsed || !node || node.nodeType !== Node.TEXT_NODE) return null;
  const textNode = /** @type {Text} */ (node);
  const field = /** @type {HTMLElement | null} */ (textNode.parentElement?.closest('[contenteditable="true"]'));
  const end = sel.focusOffset;
  const start = end - text.length;
  if (!field || start < 0 || textNode.data.slice(start, end) !== text) return null;
  const intact = () => textNode.isConnected && end <= textNode.length && textNode.data.slice(start, end) === text;
  /** @param {number} from @param {number} to */
  const select = (from, to) => {
    const r = document.createRange();
    r.setStart(textNode, from);
    r.setEnd(textNode, to);
    const s = getSelection();
    s?.removeAllRanges();
    s?.addRange(r);
    return r;
  };
  return {
    field,
    node: textNode,
    start,
    end,
    intact,
    remove() {
      if (!intact()) return false;
      field.focus();
      const r = select(start, end);
      if (!document.execCommand('insertText', false, '')) {
        r.deleteContents();
        field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
      }
      return true;
    },
    caretToEnd() {
      field.focus();
      if (intact()) select(end, end);
    },
  };
}
