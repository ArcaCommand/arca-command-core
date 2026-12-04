import { client } from '../client.js';
import { THEME_CSS, KEY_HINT_CSS, renderKeyHint, stopKeyLeaks } from 'arca-command-client';

/**
 * 화면 CSS. 색은 THEME_CSS의 --acc-* 변수로만 쓴다(사이트 테마에 따라 밝은 값·어두운 값으로 바뀐다).
 * :host는 THEME_CSS가 all: initial로 두므로 글꼴·글자색은 대화상자에 직접 정한다
 */
const CSS = `
.backdrop { position: fixed; inset: 0; z-index: 2147483000; display: grid; place-items: center; background: var(--acc-dim); }
.dialog {
  width: min(360px, calc(100vw - 32px)); padding: 16px; box-sizing: border-box;
  font: 13px/1.5 system-ui, sans-serif; color: var(--acc-fg); background: var(--acc-bg);
  border: 1px solid var(--acc-border); border-radius: 10px; box-shadow: var(--acc-shadow);
}
h2 { margin: 0 0 10px; font-size: 14px; }
textarea {
  display: block; width: 100%; box-sizing: border-box; min-height: 72px; padding: 6px 8px; resize: vertical;
  font: inherit; color: var(--acc-fg); background: var(--acc-field); border: 1px solid var(--acc-border); border-radius: 6px;
}
textarea:focus { border-color: var(--acc-active); outline: none; }
textarea::placeholder { color: var(--acc-sub); }
.buttons { display: flex; justify-content: flex-end; gap: 6px; margin-top: 10px; }
button {
  font: inherit; color: var(--acc-fg); background: var(--acc-field); border: 1px solid var(--acc-border);
  border-radius: 6px; padding: 4px 12px; cursor: pointer;
}
button:hover, button:focus-visible { border-color: var(--acc-active); background: var(--acc-hover); outline: none; }
button.primary { color: var(--acc-active-fg); background: var(--acc-active); border-color: var(--acc-active); }
.hint { margin: 10px 0 0; color: var(--acc-sub); font-size: 11px; }
`;

/**
 * 인사말을 적는 대화상자를 연다. 넣기(Ctrl+Enter)면 적은 글자로, 닫기(Esc)면 null로 끝난다.
 * 사이트 위에 띄우는 화면의 규칙을 따른다:
 * - Shadow DOM 안에 만들고 스타일 맨 앞에 THEME_CSS를 붙인다
 * - 호스트에 client.hostAttribute를 달아 열려 있는 동안 아카커맨드가 사이트 테마를 따라 data-theme을 바꾸게 한다
 * - stopKeyLeaks로 화면 안의 키가 사이트 단축키에 닿지 않게 하고, keydown은 안쪽 요소 대신 여기서 받는다
 * @param {AbortSignal} signal abort되면(HMR) 닫는다
 * @returns {Promise<string | null>}
 */
function openHellobox(signal) {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    host.setAttribute(client.hostAttribute, 'hellobox');
    host.dataset.theme = client.isDark() ? 'dark' : 'light';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${THEME_CSS}${KEY_HINT_CSS}${CSS}</style>
      <div class="backdrop">
        <div class="dialog" role="dialog" aria-modal="true" aria-label="인사말 적기">
          <h2>인사말 적기</h2>
          <textarea placeholder="넣을 인사말"></textarea>
          <div class="buttons"><button type="button" class="cancel">닫기</button><button type="button" class="primary submit">넣기</button></div>
          <p class="hint"></p>
        </div>
      </div>`;
    const textarea = /** @type {HTMLTextAreaElement} */ (root.querySelector('textarea'));
    renderKeyHint(/** @type {HTMLElement} */ (root.querySelector('.hint')), [['Ctrl+Enter', '넣기'], ['Esc', '닫기']]);

    /** @param {string | null} value */
    const finish = (value) => {
      releaseKeys();
      host.remove();
      signal.removeEventListener('abort', onAbort);
      resolve(value);
    };
    const submit = () => finish(textarea.value.trim() || null);
    const onAbort = () => finish(null);

    const releaseKeys = stopKeyLeaks(host, (e) => {
      if (e.isComposing) return; // 한글 조합 중인 키는 두고 본다
      const target = e.composedPath()[0];
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(null);
      } else if (e.key === 'Enter' && e.ctrlKey) {
        e.preventDefault();
        submit();
      } else if ((e.key === 'Enter' || e.key === ' ') && target instanceof HTMLButtonElement) {
        // stopKeyLeaks가 window에서 끊으면 Firefox는 버튼의 기본 동작을 하지 않으므로 직접 누른다
        e.preventDefault();
        target.click();
      }
    });
    root.querySelector('.cancel')?.addEventListener('click', () => finish(null));
    root.querySelector('.submit')?.addEventListener('click', submit);
    root.querySelector('.backdrop')?.addEventListener('mousedown', (e) => {
      if (e.target === e.currentTarget) finish(null);
    });
    signal.addEventListener('abort', onAbort, { once: true });

    document.body.append(host);
    textarea.focus();
  });
}

/**
 * `/hellobox`: 자기 화면(대화상자)을 띄우는 예제 명령어.
 * - 글쓰기 본문·댓글창: 이름 뒤 Enter로 대화상자를 열고, 넣으면 명령어 글자를 적은 글자로 바꾼다.
 *   enter는 Promise를 돌려줘도 되고, 그 사이 명령어 글자가 바뀌었으면 아카커맨드가 쓰지 않는다
 * - 명령어 팔레트: 적은 글자를 토스트로 보인다
 * @param {AbortSignal} signal
 */
export default function helloboxCommand(signal) {
  client.registerCommand(
    {
      name: 'hellobox',
      title: '인사말 적기 (/hellobox)',
      places: ['body', 'comment', 'palette'],
      description: '대화상자에 인사말을 적어 넣기',
      paletteDescription: '대화상자에 적은 인사말을 알림으로 보이기',
      glyph: '💬',
      noArgs: true,
      enter: async () => {
        const text = await openHellobox(signal);
        return text ? { write: text } : { remove: true };
      },
      run: async () => {
        const text = await openHellobox(signal);
        if (text) client.toast(text, 2000);
      },
    },
    signal,
  );
}
