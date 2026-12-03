/**
 * 키 안내 (공개 프로토콜). 아카커맨드의 팔레트·피커 상태 표시줄과, 기능이 띄우는 화면의 안내문이 같은 키 모양(`<kbd>`)을 쓰게 여기 한 곳에 둔다.
 * `arca-command-client`와 `arca-command-client/theme`에서 가져온다.
 *
 * ```js
 * root.innerHTML = `<style>${THEME_CSS}${KEY_HINT_CSS}${css}</style><p class="hint"></p>`;
 * renderKeyHint(root.querySelector('.hint'), [['Ctrl+Enter', '넣기'], ['Tab·↑↓', '이동'], ['Esc', '닫기']]);
 * renderKeyHint(el, '↑↓ 고르기 · Enter 실행 · Esc 닫기');   // 글자로 줘도 된다
 * renderKeyHint(el, hint, { compact: true });               // 좁은 곳: 키 이름 대신 기호(↵ ⇥ ⌫ esc)
 * ```
 *
 * - `[키, 설명]` 목록이면 키 자리를 그대로 키로 그린다. 글자면 ` · `로 나눈 조각에서 키 이름(Enter·Tab·Esc·Backspace·Space·↑↓·←→·F1~F12,
 *   앞에 Ctrl+·Shift+·Alt+·Cmd+)을 찾아 그린다. 명령어의 usage·suggest의 hint가 이 글자 방식으로 그려진다.
 * - 조각마다 한 묶음(`.key-item`)으로 두고, 묶음 사이는 `·` 대신 간격으로 띄운다. `Tab·↑↓`(둘 중 하나)·`Ctrl+Enter`(함께)는 키마다 따로 그린다.
 * - 구분 글자(` · `, `·`, `+`)는 숨길 뿐 지우지 않아 textContent는 원래 문구(목록이면 `키 설명 · 키 설명`)와 같다.
 *
 * @typedef {string | [key: string, label?: string][]} KeyHint
 */

/** 키 안내 스타일. THEME_CSS 뒤, 화면 CSS 앞에 붙인다 (`--acc-*` 변수를 쓴다). 글자 크기는 안내문을 따른다 */
export const KEY_HINT_CSS = `
.key-item { white-space: nowrap; }
.key-item ~ .key-item { margin-left: 12px; }
.key-joint { display: none; }
.key-item kbd {
  display: inline-block; min-width: 1em; padding: 1px 4px; box-sizing: content-box;
  border: 1px solid var(--acc-border); border-bottom-width: 2px; border-radius: 4px;
  background: var(--acc-field); color: var(--acc-fg); font: 600 0.92em/1.2 ui-monospace, Consolas, monospace; text-align: center;
}
.key-item kbd:has(+ .key-joint) { margin-right: 2px; }
.key-compact .key-item ~ .key-item { margin-left: 7px; }
.key-compact kbd[data-sym] { font-size: 0; }
.key-compact kbd[data-sym]::before { content: attr(data-sym); font-size: 10px; font-family: system-ui, sans-serif; }
`;

const KEY = String.raw`(?:(?:Ctrl|Shift|Alt|Cmd)\+)*(?:Enter|Tab|Esc|Backspace|Space|↑↓|←→|F\d{1,2})`;
const KEYS_SRC = String.raw`(?<![A-Za-z0-9])${KEY}(?:·${KEY})*(?![A-Za-z0-9])`;
/** matchAll용. 있는지만 볼 때는 HAS_KEY를 쓴다 (g 정규식의 test는 lastIndex를 남겨 matchAll이 중간부터 찾는다) */
const KEYS = new RegExp(KEYS_SRC, 'g');
const HAS_KEY = new RegExp(KEYS_SRC);

/** 좁은 곳에서 키 이름 대신 보일 기호 */
const SYMBOLS = { Enter: '↵', Tab: '⇥', Backspace: '⌫', Esc: 'esc' };

/** 키 모양 하나 @param {string} key */
function kbd(key) {
  const k = document.createElement('kbd');
  k.textContent = key;
  if (SYMBOLS[key]) k.dataset.sym = SYMBOLS[key];
  return k;
}

/** 숨긴 구분 글자 (textContent를 원래 문구와 같게 둔다) @param {string} text */
function joint(text) {
  const s = document.createElement('span');
  s.className = 'key-joint';
  s.textContent = text;
  return s;
}

/** `Tab·↑↓`, `Ctrl+Enter` 같은 키 묶음을 키마다 나눠 그린다 @param {string} keys @returns {Node[]} */
function keyNodes(keys) {
  return keys.split(/(?<=.)([·+])(?=.)/).map((part, i) => (i % 2 ? joint(part) : kbd(part)));
}

function itemSpan() {
  const span = document.createElement('span');
  span.className = 'key-item';
  return span;
}

/** 글자 조각 하나: 글자 사이의 키 이름을 kbd로 @param {string} text */
function textItem(text) {
  const span = itemSpan();
  let last = 0;
  for (const m of text.matchAll(KEYS)) {
    if (m.index > last) span.append(text.slice(last, m.index));
    span.append(...keyNodes(m[0]));
    last = m.index + m[0].length;
  }
  if (last < text.length) span.append(text.slice(last));
  return span;
}

/** 목록 조각 하나 @param {string} key @param {string} [label] */
function pairItem(key, label) {
  const span = itemSpan();
  span.append(...keyNodes(String(key)));
  if (label) span.append(` ${label}`);
  return span;
}

/**
 * el의 내용을 키 안내로 바꾼다. 키 이름이 없는 글자(`'맞는 후보가 없습니다'`)는 글자 그대로 둔다
 * @param {HTMLElement} el @param {KeyHint} hint
 * @param {{ compact?: boolean }} [options] compact: 키 이름 대신 기호(↵ ⇥ ⌫ esc), 묶음 사이도 좁게
 */
export function renderKeyHint(el, hint, { compact = false } = {}) {
  el.classList.toggle('key-compact', compact);
  const items = Array.isArray(hint) ? hint.map(([key, label]) => pairItem(key, label)) : HAS_KEY.test(hint) ? hint.split(' · ').map(textItem) : null;
  if (!items) {
    el.textContent = hint;
    return;
  }
  el.replaceChildren(...items.flatMap((item, i) => (i ? [joint(' · '), item] : [item])));
}
