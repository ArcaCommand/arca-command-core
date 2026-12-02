import { THEME_CSS } from './theme.js';
import { LIBRARY_SERVICE } from './protocol.js';

/** 아카커맨드 설치 주소: 가장 최근 GitHub Release의 배포본 (아카커맨드 userscript.meta.js의 downloadURL과 같다) */
export const ARCA_COMMAND_INSTALL_URL = 'https://github.com/ArcaCommand/arca-command-core/releases/latest/download/ArcaCommand.user.js';

/**
 * 아카커맨드가 없거나 프로토콜 버전이 맞지 않을 때 화면 아래에 띄우는 안내 배너.
 * Tampermonkey 메뉴(menu.js)는 열어 봐야 보이므로, 왜 아무것도 동작하지 않는지 페이지에서 바로 알린다.
 *
 * - 클라이언트 스크립트가 여럿이어도 배너는 하나다: 먼저 띄운 스크립트가 그리고(주인), 다른 스크립트는 배너의 속성에 자기 줄을 더한다.
 *   페이지 DOM은 스크립트끼리 함께 보므로 속성으로 주고받는다 (data-entries: { 스크립트 이름: { kind, update } } JSON).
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
  };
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
    timer = setTimeout(() => {
      if (!signal.aborted && !closed && client.status === 'waiting') setEntry(name, { kind: 'missing' }, installUrl);
    }, waitMs);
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

/** 배너의 버튼을 누르면 보내는 window 이벤트. detail: JSON { t: 'never' | 'close' } */
export const NOTICE_EVENT = 'arca-command:notice';
/** 배너 호스트에 다는 속성 (스크립트 사이에 함께 본다) */
const HOST_ATTR = 'data-arca-command-notice';

/** @returns {HTMLElement | null} */
const findHost = () => document.querySelector(`[${HOST_ATTR}]`);

/** @param {HTMLElement} host @returns {Record<string, { kind: string, update?: string }>} */
function readEntries(host) {
  try {
    const v = JSON.parse(host.getAttribute('data-entries') || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

/**
 * 배너에 이 스크립트의 줄을 넣거나(entry) 뺀다(null). 배너가 없으면 이 스크립트가 주인이 되어 만든다
 * @param {string} name @param {{ kind: string, update?: string } | null} entry @param {string} [installUrl]
 */
function setEntry(name, entry, installUrl) {
  let host = findHost();
  if (!host) {
    if (!entry) return;
    host = createHost(installUrl);
  }
  const entries = readEntries(host);
  if (entry) entries[name] = entry;
  else delete entries[name];
  if (!Object.keys(entries).length) host.remove();
  else host.setAttribute('data-entries', JSON.stringify(entries));
}

/** 등장 애니메이션 시간 (ms) */
const ENTER_MS = 500;

const ICON_TERMINAL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 17l6-5-6-5"/><path d="M12 19h8"/></svg>';
const ICON_CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

/** 배너를 만든다. 속성이 바뀌면(다른 스크립트가 줄을 더하면) 리렌더한다 @param {string} [installUrl] */
function createHost(installUrl) {
  const host = document.createElement('div');
  host.setAttribute(HOST_ATTR, '');
  // 사이트 테마를 알 수 없으므로 늘 어두운 값을 쓴다
  host.dataset.theme = 'dark';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${THEME_CSS}${CSS}</style>
    <section class="box" role="alert">
      <header>
        <span class="icon">${ICON_TERMINAL}</span>
        <strong class="title"></strong>
        <button type="button" class="close" aria-label="닫기" title="이 페이지에서 닫기">${ICON_CLOSE}</button>
      </header>
      <ul class="lines"></ul>
      <footer>
        <span class="hint">설치·업데이트한 뒤 새로 고치세요</span>
        <button type="button" class="never">다시 보지 않기</button>
        ${installUrl ? '<button type="button" class="install">설치하기</button>' : ''}
      </footer>
    </section>`;
  const title = /** @type {HTMLElement} */ (root.querySelector('.title'));
  const lines = /** @type {HTMLElement} */ (root.querySelector('.lines'));
  const install = /** @type {HTMLElement | null} */ (root.querySelector('.install'));
  const render = () => {
    const entries = Object.entries(readEntries(host));
    const mismatch = entries.some(([, e]) => e.kind === 'mismatch');
    title.textContent = mismatch ? '아카커맨드 확인이 필요합니다' : '아카커맨드가 필요합니다';
    // 아카커맨드를 받아야 하는 줄이 있을 때만 [설치하기]·[업데이트하기]를 보인다
    const needInstall = entries.some(([, e]) => e.kind !== 'mismatch');
    const needUpdate = entries.some(([, e]) => e.kind === 'mismatch' && (e.update ?? '아카커맨드') === '아카커맨드');
    if (install) {
      install.hidden = !needInstall && !needUpdate;
      install.textContent = needInstall ? '설치하기' : '업데이트하기';
    }
    lines.replaceChildren(
      ...entries.map(([n, e]) => {
        const li = document.createElement('li');
        li.className = e.kind === 'mismatch' ? 'mismatch' : 'missing';
        const dot = document.createElement('span');
        dot.className = 'dot';
        const name = document.createElement('span');
        name.className = 'name';
        name.textContent = n;
        const state = document.createElement('span');
        state.className = 'state';
        state.textContent = e.kind === 'mismatch' ? `아카커맨드와 버전 맞지 않음 · ${e.update ?? '아카커맨드'} 업데이트` : '아카커맨드 없음 · 설치 필요';
        li.append(dot, name, state);
        return li;
      }),
    );
  };
  render();
  new MutationObserver(render).observe(host, { attributes: true, attributeFilter: ['data-entries'] });
  const send = (t) => window.dispatchEvent(new CustomEvent(NOTICE_EVENT, { detail: JSON.stringify({ t }) }));
  install?.addEventListener('click', () => window.open(installUrl, '_blank', 'noopener'));
  root.querySelector('.never')?.addEventListener('click', () => {
    send('never');
    host.remove();
  });
  root.querySelector('.close')?.addEventListener('click', () => {
    send('close');
    host.remove();
  });
  document.body.append(host);
  return host;
}

const CSS = `
.box {
  position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 2147483647;
  width: min(460px, calc(100vw - 32px)); box-sizing: border-box; overflow: hidden;
  border-radius: 12px; border: 1px solid var(--aha-border);
  background: var(--aha-bg); color: var(--aha-fg); font: 13px/1.5 system-ui, sans-serif; box-shadow: var(--aha-shadow);
  animation: enter ${ENTER_MS}ms cubic-bezier(.2, .8, .2, 1);
}
@keyframes enter { from { opacity: 0; transform: translate(-50%, 12px); } }
@media (prefers-reduced-motion: reduce) { .box { animation: none; } }
svg { width: 18px; height: 18px; display: block; }
header { display: flex; align-items: center; gap: 10px; padding: 10px 8px 8px 16px; }
.icon { color: var(--aha-active); }
.title { flex: 1; min-width: 0; font-size: 14px; font-weight: 600; }
.lines { list-style: none; margin: 0; padding: 0 16px; }
li { display: flex; align-items: baseline; gap: 10px; padding: 8px 0; border-top: 1px solid var(--aha-border); }
.dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; align-self: center; background: var(--aha-active); }
.mismatch .dot { background: var(--aha-warn); }
.name { font-weight: 500; flex-shrink: 0; }
.state { flex: 1; min-width: 0; text-align: right; color: var(--aha-sub); font-size: 12px; }
footer {
  display: flex; align-items: center; gap: 4px; padding: 8px 12px 8px 16px;
  background: var(--aha-field); border-top: 1px solid var(--aha-border);
}
.hint { flex: 1; min-width: 0; color: var(--aha-sub); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
button { font: inherit; color: inherit; cursor: pointer; border: 0; background: none; outline: none; }
button[hidden] { display: none; }
.never { padding: 5px 10px; border-radius: 6px; color: var(--aha-sub); }
.install { padding: 5px 14px; border-radius: 6px; background: var(--aha-active); color: var(--aha-active-fg); font-weight: 600; }
.close { width: 28px; height: 28px; display: grid; place-items: center; padding: 0; border-radius: 6px; color: var(--aha-sub); }
.never:hover, .never:focus-visible, .close:hover, .close:focus-visible { background: var(--aha-hover); color: var(--aha-fg); }
.install:hover, .install:focus-visible { filter: brightness(1.1); box-shadow: 0 0 0 2px var(--aha-bg), 0 0 0 4px var(--aha-active); }
`;
