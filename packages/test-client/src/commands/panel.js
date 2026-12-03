import { client, PAGE } from '../client.js';
import { THEME_CSS, KEY_HINT_CSS, renderKeyHint } from 'arca-command-client';
import { stopKeyLeaks } from '../platform/dom.js';

const CSS = `
.panel {
  position: fixed; right: 24px; bottom: 24px; z-index: 2147483000; width: 280px; padding: 14px 16px;
  font: 13px/1.5 system-ui, sans-serif; color: var(--acc-fg); background: var(--acc-bg);
  border: 1px solid var(--acc-border); border-radius: 10px; box-shadow: var(--acc-shadow);
}
h2 { margin: 0 0 8px; font-size: 14px; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; margin: 0 0 10px; }
dt { color: var(--acc-sub); }
dd { margin: 0; }
.hint { margin: 10px 0 0; color: var(--acc-sub); font-size: 11px; }
button {
  font: inherit; color: var(--acc-fg); background: var(--acc-field); border: 1px solid var(--acc-border);
  border-radius: 6px; padding: 4px 10px; cursor: pointer;
}
button:hover, button:focus-visible { border-color: var(--acc-active); background: var(--acc-hover); outline: none; }
`;

const SERVICES = ['toast', 'removeToast', 'upload', 'insertHtml', 'saveUndo'];

/**
 * 테스트 화면을 연다: 사이트 테마(isDark)·섀도 호스트 속성(hostAttribute, 열린 동안 테마 따라가기)·THEME_CSS·
 * 키 막기(stopKeyLeaks)·키 안내(renderKeyHint)와, 아카커맨드가 알려 준 것(page·status·supports)을 보인다. Esc·닫기로 닫는다
 * @param {AbortSignal} signal
 */
function openPanel(signal) {
  document.querySelector(`[${client.hostAttribute}="test-panel"]`)?.remove();
  const host = document.createElement('div');
  host.setAttribute(client.hostAttribute, 'test-panel');
  host.dataset.theme = client.isDark() ? 'dark' : 'light';
  const root = host.attachShadow({ mode: 'open' });
  const { page } = client;
  const rows = [
    ['페이지', `${page.type}${page.channel ? ` · ${page.channel}` : ''}${page.articleId ? ` · ${page.articleId}` : ''}`],
    ['연결', client.status],
    ['어두운 테마', client.isDark() ? '예' : '아니오'],
    ['호스트 서비스', SERVICES.filter((s) => client.supports(s)).join(' ') || '없음'],
    ['글쓰기 화면', page.type === PAGE.WRITE || page.type === PAGE.EDIT ? '예' : '아니오'],
  ];
  root.innerHTML = `<style>${THEME_CSS}${KEY_HINT_CSS}${CSS}</style><div class="panel" role="dialog" aria-label="아카커맨드 테스트"><h2>아카커맨드 테스트</h2><dl>${rows
    .map(([k, v]) => `<dt>${k}</dt><dd data-key="${k}">${v}</dd>`)
    .join('')}</dl><button type="button" class="close">닫기</button><p class="hint"></p></div>`;
  renderKeyHint(/** @type {HTMLElement} */ (root.querySelector('.hint')), [['Enter', '닫기 누르기'], ['Esc', '닫기']]);
  const close = () => {
    off();
    host.remove();
  };
  const off = stopKeyLeaks(host, (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if ((e.key === 'Enter' || e.key === ' ') && e.composedPath()[0] instanceof HTMLButtonElement) {
      e.preventDefault();
      /** @type {HTMLButtonElement} */ (e.composedPath()[0]).click();
    }
  });
  root.querySelector('.close')?.addEventListener('click', close);
  signal.addEventListener('abort', close, { once: true });
  document.body.append(host);
  /** @type {HTMLButtonElement | null} */ (root.querySelector('.close'))?.focus();
}

/**
 * /tpanel: 기능이 띄우는 자기 화면을 테스트한다 (테마·호스트 속성·THEME_CSS·키 막기·키 안내). 명령어 팔레트에서도 연다
 * @param {AbortSignal} signal
 */
export default function panelCommand(signal) {
  client.registerCommand(
    {
      name: 'tpanel',
      places: ['body', 'comment', 'palette'],
      description: '테스트 화면 열기 (테스트)',
      glyph: '🪟',
      noArgs: true,
      enter() {
        openPanel(signal);
        return { remove: true };
      },
      run() {
        openPanel(signal);
      },
    },
    signal,
  );
}
