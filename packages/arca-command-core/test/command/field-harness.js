/**
 * 입력 필드 명령어(field/index.js)를 댓글창(textarea)으로 테스트하는 도우미. 엔진의 키·`/` 검사·피커를 그대로 돌린다.
 * 본문(contenteditable)은 happy-dom의 선택 영역이 불완전해 브라우저 테스트가 맡는다.
 *
 *   // @vitest-environment happy-dom
 *   const f = useFieldHarness();
 *   f.command({ name: 'tx', places: ['comment'], ... });
 *   f.type('/tx 사');  f.press('Enter');  f.value  f.picker()
 */
import { afterEach, beforeEach, vi } from 'vitest';
import { configure } from '../../src/command/config.js';
import { watchTypedSlash } from '../../src/command/field/typed-slash.js';
import { setupFieldCommands } from '../../src/command/field/index.js';
import { registerCommand } from '../../src/command/registry.js';

export const tick = () => new Promise((r) => setTimeout(r, 0));

export function useFieldHarness() {
  /** @type {AbortController} */
  let ac;
  /** @type {HTMLTextAreaElement} */
  let ta;

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // happy-dom에는 execCommand가 없다. 엔진의 대체 경로(setRangeText + input 이벤트)를 타게 한다
    /** @type {any} */ (document).execCommand = () => false;
    configure({ richFields: [], plainFields: ['textarea.reply'], isDark: () => false, hostAttribute: 'data-arca-command' });
    ac = new AbortController();
    watchTypedSlash(ac.signal);
    setupFieldCommands(ac.signal);
    ta = document.createElement('textarea');
    ta.className = 'reply';
    document.body.append(ta);
    ta.focus();
  });

  afterEach(() => {
    ac.abort();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  /** 키를 누르고 후보가 그려질 때까지(한 틱) 기다린다 @returns {Promise<KeyboardEvent>} */
  async function press(key, opts) {
    const e = pressNow(key, opts);
    await tick();
    return e;
  }

  /** 키를 누른다. 막지 않은 Enter·글자는 textarea의 기본 동작(글자 넣기)을 흉내 낸다 @returns {KeyboardEvent} */
  function pressNow(key, { shift = false, ctrl = false, target = /** @type {HTMLElement} */ (ta) } = {}) {
    const e = new KeyboardEvent('keydown', { key, code: key, shiftKey: shift, ctrlKey: ctrl, bubbles: true, cancelable: true, composed: true });
    target.dispatchEvent(e);
    if (!e.defaultPrevented && target === ta && !ctrl) {
      const ch = key === 'Enter' ? '\n' : key.length === 1 ? key : null;
      if (ch) insert(ch);
      if (key === 'Backspace') {
        const at = ta.selectionStart;
        if (at > 0) {
          ta.setRangeText('', at - 1, at, 'end');
          ta.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
        }
      }
    }
    return e;
  }

  /** 사용자가 친 글자처럼 커서 자리에 넣는다 */
  function insert(ch) {
    ta.setRangeText(ch, ta.selectionStart, ta.selectionEnd, 'end');
    ta.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch }));
  }

  /** 글자를 하나씩 치고 후보가 그려질 때까지 기다린다 (엔진은 suggest 결과를 Promise로 받아 그린다) */
  async function type(text) {
    for (const ch of text) pressNow(ch);
    await tick();
  }

  /** 입력 필드 피커의 모양 */
  function picker() {
    const root = document.querySelector('[data-arca-command="command-list"]')?.shadowRoot;
    const panel = /** @type {HTMLElement | null} */ (root?.querySelector('.picker'));
    if (!root || !panel || panel.hidden) return { open: false, layout: null, items: [], active: -1, status: '', flags: '', groups: [] };
    const cells = [...root.querySelectorAll('[data-index]')];
    return {
      open: true,
      layout: panel.dataset.layout,
      items: cells.map((c) => c.getAttribute('aria-label') ?? ''),
      active: cells.findIndex((c) => c.classList.contains('active')),
      status: root.querySelector('.status')?.textContent ?? '',
      flags: root.querySelector('.flags')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      groups: [...root.querySelectorAll('.sec')].map((s) => s.textContent),
    };
  }

  /** 그리드 검색창 */
  const searchInput = () => /** @type {HTMLInputElement} */ (document.querySelector('[data-arca-command="command-list"]')?.shadowRoot?.querySelector('.search'));

  return {
    /** 엔진 레지스트리에 명령어를 등록한다 (이 테스트가 끝나면 빠진다) @param {any} def */
    command: (def) => registerCommand({ description: def.name, places: ['comment'], ...def }, ac.signal),
    type,
    press,
    picker,
    searchInput,
    /** 그리드 검색창에 친다 */
    async search(text) {
      const input = searchInput();
      input.value += text;
      input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
      await tick();
    },
    /** 사용자가 치지 않은 글자로 바꾼다 (붙여넣기·원래 있던 글자) */
    setValue(v) {
      ta.value = v;
      ta.setSelectionRange(v.length, v.length);
      ta.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
    },
    get value() {
      return ta.value;
    },
    get caret() {
      return ta.selectionStart;
    },
    get field() {
      return ta;
    },
  };
}
