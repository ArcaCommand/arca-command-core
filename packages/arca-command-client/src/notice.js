import { THEME_CSS, NOTICE_CSS, NOTICE_ICONS } from './theme.js';
import { LIBRARY_SERVICE, parseVersion } from './protocol.js';
import { NOTICE_EVENT, NOTICE_HOST_ATTR, NOTICE_OWNER_ATTR, readNoticeEntries } from './compat.js';
import { version as CLIENT_VERSION } from '../package.json';

export { NOTICE_EVENT };

/** 아카커맨드 설치 주소: 가장 최근 GitHub Release의 배포본 (아카커맨드 userscript.meta.js의 downloadURL과 같다) */
export const ARCA_COMMAND_INSTALL_URL = 'https://github.com/ArcaCommand/arca-command-core/releases/latest/download/ArcaCommand.user.js';

/**
 * 아카커맨드가 없거나 프로토콜 버전이 맞지 않을 때 화면 아래에 띄우는 안내 배너.
 * Tampermonkey 메뉴(menu.js)는 열어 봐야 보이므로, 왜 아무것도 동작하지 않는지 페이지에서 바로 알린다.
 *
 * - 아카커맨드가 없으면 모든 스크립트가 기다리므로 스크립트 이름 없이 아카커맨드 설치 카드 하나를 띄운다.
 * - 버전이 맞지 않는(프로토콜이 다르거나, 라이브러리를 모르는 옛 아카커맨드) 스크립트나, 아카커맨드는 답했는데 이어지지 못한(unreachable)
 *   스크립트가 있으면 스크립트별 목록 카드로 띄운다. 목록 카드에서는 아카커맨드가 있다는 뜻이므로 missing 줄도 "연결하지 못함"으로 그린다.
 *   연결하지 못한 줄의 [다시 연결]은 NOTICE_EVENT { t: 'retry' }로 모든 스크립트에 알리고, 기다리는 스크립트는 client.reconnect()로 다시 찾는다.
 *   아카커맨드와 이어진 뒤의 문제(라이브러리 없음·버전)는 아카커맨드가 같은 모양(NOTICE_CSS)의 카드로 알린다.
 *
 * - 클라이언트 스크립트가 여럿이어도 배너는 하나다: 먼저 띄운 스크립트가 그리고(주인), 다른 스크립트는 배너의 속성에 자기 줄을 더한다.
 *   페이지 DOM은 스크립트끼리 함께 보므로 속성으로 주고받는다 (data-entries: { 스크립트 이름: { kind, update, client } } JSON).
 *   주인보다 이 패키지의 판이 높은 스크립트가 줄을 넣으면 그 스크립트가 배너를 다시 그린다(늘 가장 새 판의 모양·문구로 보인다).
 *   배너의 모양(속성·줄·버튼 이벤트)은 호환 층(compat.js)이라 바꾸지 않는다.
 * - [다시 보지 않기]·닫기는 window 이벤트(NOTICE_EVENT)로 모든 스크립트에 알린다. 다시 보지 않기는 스크립트마다 자기 저장소에 남긴다.
 * - 아카커맨드가 없으면 사이트 테마를 알 수 없어(client.isDark()) 어느 테마에서나 눈에 띄게 늘 어두운 테마(THEME_CSS의 data-theme="dark" 값)로 그린다.
 * - 아카커맨드와 이어지면(늦게 떠도) 자기 줄을 빼고, 줄이 없으면 배너를 지운다. 다시 보지 않기도 푼다.
 * 이 패키지는 GM API를 쓰지 않으므로 저장은 스크립트가 never로 넘긴다.
 *
 * @param {ReturnType<typeof import('./index.js').createClient>} client
 * @param {{
 *   never: { get: () => boolean, set: (v: boolean) => void },
 *   signal: AbortSignal,
 *   waitMs?: number,
 *   installUrl?: string,
 * }} options
 *   never: 다시 보지 않기 값 (스크립트의 GM 저장소). signal: abort되면 자기 줄을 뺀다.
 *   waitMs: 이만큼 이어지지 않으면 띄운다 (기본 2초, 메뉴와 같다).
 *   installUrl: [설치하기] 버튼이 여는 아카커맨드 설치 주소 (기본 ARCA_COMMAND_INSTALL_URL, 빈 글자면 버튼을 보이지 않는다)
 */
export function setupClientNotice(client, { never, signal, waitMs = 2000, installUrl = ARCA_COMMAND_INSTALL_URL }) {
  const name = client.info.name;
  let timer = 0;
  /** 이 페이지에서 닫았는지 */
  let closed = false;

  const onNotice = (/** @type {Event} */ e) => {
    let msg = null;
    try {
      msg = JSON.parse(/** @type {CustomEvent} */ (e).detail);
    } catch {
      return;
    }
    if (msg?.t === 'never') never.set(true);
    if (msg?.t === 'never' || msg?.t === 'close') closed = true;
    if (msg?.t === 'retry') retry();
  };

  /** [다시 연결]: 아카커맨드를 다시 찾고, 그래도 이어지지 않으면 줄을 지금 상태로 다시 넣는다 */
  function retry() {
    if (signal.aborted || client.status !== 'waiting') return;
    client.reconnect();
    clearTimeout(timer);
    timer = setTimeout(waited, waitMs);
  }

  /** 기다려도 이어지지 않았을 때: 아카커맨드가 답했으면 unreachable, 아니면 missing */
  function waited() {
    if (signal.aborted || closed || client.status !== 'waiting') return;
    setEntry(name, { kind: client.connecting ? 'unreachable' : 'missing' }, installUrl);
  }
  window.addEventListener(NOTICE_EVENT, onNotice, { signal });

  /** @param {import('./index.js').Status} status */
  function update(status) {
    clearTimeout(timer);
    // 필요한 라이브러리가 있는데 아카커맨드가 라이브러리를 모르면(옛 판) 아카커맨드를 업데이트하라고 알린다.
    // 라이브러리가 없거나 버전이 맞지 않는 것은 아카커맨드가 알린다 (스크립트마다 이 패키지의 판이 달라도 안내가 하나로 맞게)
    if (status === 'ready' && !signal.aborted && client.info.requires?.length && !client.supports(LIBRARY_SERVICE)) {
      if (never.get() || closed) return;
      setEntry(name, { kind: 'mismatch', update: '아카커맨드' }, installUrl);
      return;
    }
    if (status === 'ready' || signal.aborted) {
      setEntry(name, null);
      // 한 번 이어지면 다시 보지 않기를 푼다: 나중에 아카커맨드를 지우거나 끄면 다시 알린다
      if (status === 'ready' && never.get()) never.set(false);
      return;
    }
    if (closed || never.get()) return;
    if (status === 'mismatch') {
      const m = client.mismatch;
      setEntry(name, { kind: 'mismatch', update: m && m.host < m.client ? '아카커맨드' : name }, installUrl);
      return;
    }
    timer = setTimeout(waited, waitMs);
  }

  update(client.status);
  client.onStatus(update, signal);
  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer);
      setEntry(name, null);
    },
    { once: true },
  );
}

const HOST_ATTR = NOTICE_HOST_ATTR;

/** @returns {HTMLElement | null} */
const findHost = () => document.querySelector(`[${HOST_ATTR}]`);

/** @param {HTMLElement} host */
const readEntries = (host) => readNoticeEntries(host.getAttribute('data-entries'));

/** 패키지 버전 a가 b보다 높은지 (모양이 틀린 버전은 가장 낮게 본다) @param {unknown} a @param {unknown} b */
function newer(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x) return false;
  if (!y) return true;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/**
 * 배너에 이 스크립트의 줄을 넣거나(entry) 뺀다(null). 배너가 없으면 이 스크립트가 주인이 되어 만든다.
 * 배너를 그린 판보다 이 판이 높으면 줄을 그대로 옮겨 이 판으로 다시 그린다
 * @param {string} name @param {{ kind: string, update?: string } | null} entry @param {string} [installUrl]
 */
function setEntry(name, entry, installUrl) {
  let host = findHost();
  if (!host) {
    if (!entry) return;
    host = createHost(installUrl);
  } else if (entry && newer(CLIENT_VERSION, host.getAttribute(NOTICE_OWNER_ATTR))) {
    const old = host;
    host = createHost(installUrl);
    host.setAttribute('data-entries', old.getAttribute('data-entries') || '{}');
    old.remove();
  }
  const entries = readEntries(host);
  if (entry) entries[name] = { ...entry, client: CLIENT_VERSION };
  else delete entries[name];
  if (!Object.keys(entries).length) host.remove();
  else host.setAttribute('data-entries', JSON.stringify(entries));
}

/** 아카커맨드가 없을 때의 카드 (1-A): 모든 스크립트가 기다리므로 스크립트 이름 없이 아카커맨드 설치만 알린다 */
const SOLO_HTML = (/** @type {string | undefined} */ installUrl) => `
  <section class="box solo" role="alert">
    <div class="top">
      <span class="badge">${NOTICE_ICONS.terminal}</span>
      <div class="body">
        <strong class="title">아카커맨드를 설치해 주세요</strong>
        <p class="desc">아카커맨드가 있어야 명령어 스크립트가 동작합니다. 설치하고 켠 뒤 페이지를 새로 고치세요.</p>
      </div>
      <button type="button" class="close" aria-label="닫기" title="이 페이지에서 닫기">${NOTICE_ICONS.close}</button>
    </div>
    <div class="foot">
      <button type="button" class="never">다시 보지 않기</button>
      ${installUrl ? '<button type="button" class="install primary">아카커맨드 설치</button>' : ''}
    </div>
  </section>`;

/** 버전이 맞지 않을 때의 카드: 스크립트마다 한 줄 (모양은 THEME_CSS의 NOTICE_CSS, 아카커맨드의 라이브러리 안내와 같다) */
const LIST_HTML = `
  <section class="box" role="alert">
    <header>
      <span class="icon">${NOTICE_ICONS.terminal}</span>
      <strong class="title">확인이 필요한 스크립트</strong>
      <button type="button" class="close" aria-label="닫기" title="이 페이지에서 닫기">${NOTICE_ICONS.close}</button>
    </header>
    <ul class="lines"></ul>
    <footer>
      <button type="button" class="never">다시 보지 않기</button>
    </footer>
  </section>`;

/** 배너를 만든다. 속성이 바뀌면(다른 스크립트가 줄을 더하면) 리렌더한다 @param {string} [installUrl] */
function createHost(installUrl) {
  const host = document.createElement('div');
  host.setAttribute(HOST_ATTR, '');
  host.setAttribute(NOTICE_OWNER_ATTR, CLIENT_VERSION);
  // 사이트 테마를 알 수 없으므로 늘 어두운 값을 쓴다
  host.dataset.theme = 'dark';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${THEME_CSS}${NOTICE_CSS}${CSS}</style><div class="frame"></div>`;
  const frame = /** @type {HTMLElement} */ (root.querySelector('.frame'));
  /** 지금 그린 모양 (바뀔 때만 다시 만든다: 줄만 바뀌면 등장 애니메이션을 다시 하지 않는다) */
  let mode = '';
  /** [다시 연결]을 누른 뒤 막아 두는 중인지 (그 사이 줄을 다시 그려도 막아 둔다) */
  let busy = false;
  const showBusy = () => {
    for (const b of root.querySelectorAll('button.retry')) {
      b.toggleAttribute('disabled', busy);
      b.textContent = busy ? '연결 중…' : '다시 연결';
    }
  };
  const render = () => {
    const entries = Object.entries(readEntries(host));
    // 모두 아카커맨드 없음이면 아카커맨드 카드 하나. 버전이 맞지 않는(또는 이 판이 모르는 kind의) 스크립트가 있으면 스크립트별 목록
    const next = entries.every(([, e]) => e.kind === 'missing') ? 'solo' : 'list';
    if (next !== mode) {
      mode = next;
      frame.innerHTML = mode === 'solo' ? SOLO_HTML(installUrl) : LIST_HTML;
    }
    if (mode === 'solo') return;
    /** @type {HTMLElement} */ (frame.querySelector('.lines')).replaceChildren(...entries.map(([n, e]) => row(n, e, installUrl)));
    if (busy) showBusy();
  };
  render();
  new MutationObserver(render).observe(host, { attributes: true, attributeFilter: ['data-entries'] });
  const send = (t) => window.dispatchEvent(new CustomEvent(NOTICE_EVENT, { detail: JSON.stringify({ t }) }));
  root.addEventListener('click', (ev) => {
    const button = /** @type {HTMLElement} */ (ev.target).closest('button');
    if (!button) return;
    if (button.classList.contains('retry')) {
      // 누른 뒤 잠깐 막아 둔다 (스크립트가 다시 찾는 시간보다 조금 길게)
      busy = true;
      showBusy();
      send('retry');
      setTimeout(() => {
        busy = false;
        showBusy();
      }, RETRY_MS);
    } else if (button.classList.contains('install')) window.open(button.dataset.url || installUrl, '_blank', 'noopener');
    else if (button.classList.contains('never') || button.classList.contains('close')) {
      send(button.classList.contains('never') ? 'never' : 'close');
      host.remove();
    }
  });
  document.body.append(host);
  return host;
}

/** [다시 연결]을 막아 두는 시간 (스크립트가 다시 찾는 기본 2초보다 조금 길게) */
const RETRY_MS = 2500;

/**
 * 목록 카드의 한 줄 (스크립트 하나)
 * @param {string} name @param {{ kind: string, update?: string }} e @param {string} [installUrl]
 */
function row(name, e, installUrl) {
  const li = document.createElement('li');
  const dot = document.createElement('span');
  dot.className = 'dot warn';
  const label = document.createElement('span');
  label.className = 'name';
  label.textContent = name;
  const issues = document.createElement('span');
  issues.className = 'issues';
  const issue = document.createElement('span');
  issue.className = 'issue';
  const text = document.createElement('span');
  const update = e.update ?? '아카커맨드';
  /** @param {string} cls @param {string} label */
  const button = (cls, label) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `${cls} small`;
    b.textContent = label;
    issue.append(b);
  };
  if (e.kind === 'mismatch') {
    text.textContent = update === '아카커맨드' ? '아카커맨드가 옛 버전' : `아카커맨드와 버전 맞지 않음 · ${update} 업데이트`;
    issue.append(text);
    // 아카커맨드를 받아야 할 때만 버튼 (스크립트 쪽 업데이트 주소는 모른다)
    if (installUrl && update === '아카커맨드') button('install', '업데이트');
  } else {
    // missing(목록 카드가 떴다면 아카커맨드는 있다)·unreachable, 그리고 다른 판이 넣은 이 판이 모르는 kind (배너 모양은 호환 층이라 kind가 늘 수 있다)
    text.textContent = '아카커맨드와 연결하지 못함';
    issue.append(text);
    button('retry', '다시 연결');
  }
  issues.append(issue);
  li.append(dot, label, issues);
  return li;
}

/* 목록 카드의 모양은 NOTICE_CSS. 여기는 아카커맨드 카드(solo)·z-index·[다시 연결]을 막아 둔 모양만 */
const CSS = `
.box { z-index: 2147483647; }
.small:disabled { opacity: .6; cursor: default; border-color: var(--acc-border); background: none; }
.solo { width: min(420px, calc(100vw - 32px)); border-radius: 14px; }
.solo .top { display: flex; gap: 12px; padding: 16px 10px 0 16px; }
.solo .badge {
  width: 40px; height: 40px; border-radius: 10px; flex-shrink: 0; display: grid; place-items: center;
  color: var(--acc-active); background: color-mix(in srgb, var(--acc-active) 18%, transparent);
}
.solo .badge svg { width: 22px; height: 22px; }
.solo .body { flex: 1; min-width: 0; }
.solo .title { display: block; font-size: 15px; }
.solo .desc { margin: 2px 0 0; color: var(--acc-sub); }
.solo .foot { display: flex; gap: 4px; justify-content: flex-end; padding: 12px; }
`;
