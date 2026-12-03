import { THEME_CSS } from 'arca-command-client/theme';
import { isDarkPage, HOST_ATTRIBUTE } from '../site/theme.js';

const SHOW_MS = 2000;

/* 색 변수·all: initial·color-scheme은 arca-command-client의 THEME_CSS가 앞에 붙는다 */
const CSS = `
.toast {
  position: fixed;
  z-index: 2147483000;
  left: 50%;
  bottom: 48px;
  transform: translateX(-50%);
  box-sizing: border-box;
  max-width: calc(100vw - 32px);
  padding: 8px 14px;
  border: 1px solid var(--acc-border);
  border-radius: 8px;
  background: var(--acc-bg);
  color: var(--acc-fg);
  box-shadow: var(--acc-shadow);
  font: 14px/1.4 system-ui, sans-serif;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.15s;
}
.toast.show { opacity: 1; }
`;

/** @type {{ host: HTMLElement, box: HTMLElement, timer: number } | null} */
let current = null;

/**
 * 화면 아래에 잠깐 토스트를 띄운다. 입력 요소가 없어 키 이벤트를 막지 않는다.
 * 이미 떠 있으면 글자만 바꾸고 시간을 다시 잰다.
 * @param {string} text
 * @param {number} [ms] 보일 시간. 0이면 다음 showToast·removeToast까지 그대로 둔다 (진행 상황 등)
 */
export function showToast(text, ms = SHOW_MS) {
  if (!current) {
    const host = document.createElement('div');
    host.setAttribute(HOST_ATTRIBUTE, 'toast');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${THEME_CSS}${CSS}</style><div class="toast" role="status"></div>`;
    current = { host, box: root.querySelector('.toast'), timer: 0 };
  }
  const t = current;
  if (!t.host.isConnected) document.body.append(t.host);
  t.host.dataset.theme = isDarkPage() ? 'dark' : 'light';
  t.box.textContent = text;
  // 붙인 직후에는 전환이 일어나지 않으므로 다음 프레임에 보인다
  requestAnimationFrame(() => t.box.classList.add('show'));
  clearTimeout(t.timer);
  if (!ms) return;
  t.timer = window.setTimeout(() => {
    t.box.classList.remove('show');
    t.timer = window.setTimeout(() => t.host.remove(), 200);
  }, ms);
}

/** 띄운 토스트를 지운다 (기능 정리용) */
export function removeToast() {
  if (!current) return;
  clearTimeout(current.timer);
  current.host.remove();
  current = null;
}
