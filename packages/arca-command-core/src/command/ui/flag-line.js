import css from './flag-line.css?inline';

/**
 * 옵션 바: 명령어 목록·멤버 피커·명령어 팔레트에서 목록과 상태 표시줄 사이에 두는 한 줄.
 * 명령어의 옵션(플래그)을 칩으로 보이고, 검색어처럼 인자를 받는 명령어면 그 아래 줄에 받는 것을 명령어마다의 말로 따로 보인다(`검색어 [이름 | 기수 | 별명]`, `금액 [예: 1500원]`).
 * '인자'라는 말은 쓰지 않는다. 두 줄의 앞 글자(`옵션`·`검색어`)는 한 열로 맞춘다. 칩에는 글자(`-g`, `-n <개수>`)만 쓰고 설명은 넣지 않는다
 * (설명은 `-`를 친 뒤 뜨는 옵션 목록이 보인다). 상태 표시줄은 다음에 칠 것과 키 안내만 둔다.
 * 내용(어떤 칩을 보일지)은 commands/command-line.js의 flagLine이 만든다.
 *
 * @typedef {object} FlagLine
 * @property {string} label  칩 앞의 글자 (예: '옵션', '쓴 옵션')
 * @property {FlagChip[]} chips
 * @property {{ label: string, text: string } | null} [arg]  받는 인자. 옵션 아래 줄에 label(`검색어`)과 점선 칩(text: `이름·기수·별명`)으로 보인다
 * @property {string | null} [message]  잘못 쓴 옵션의 힌트. 옵션 칩 아래에 경고색으로 보인다
 *
 * @typedef {object} FlagChip
 * @property {string} text  예: '-g', '-n <개수>'
 * @property {'on' | 'wait' | 'bad'} [kind]  on: 쓴 옵션(✓), wait: 값을 기다리는 옵션, bad: 없는 옵션
 */

/** 옵션 바 스타일. 화면의 Shadow DOM 스타일 뒤에 붙인다 (`--aha-*` 변수를 쓴다) */
export const FLAG_LINE_CSS = css;

/** 옵션 바 요소를 만든다 (처음에는 숨겨 둔다) */
export function createFlagLine() {
  const el = document.createElement('div');
  el.className = 'flags';
  el.hidden = true;
  return el;
}

/**
 * @param {HTMLElement} el createFlagLine으로 만든 요소
 * @param {FlagLine | null} line null이면 숨긴다
 */
export function renderFlagLine(el, line) {
  el.hidden = !line;
  if (!line) {
    el.replaceChildren();
    return;
  }
  const make = (tag, cls, text = '') => {
    const s = document.createElement(tag);
    s.className = cls;
    s.textContent = text;
    return s;
  };
  /** 한 줄: 앞 글자 칸 + 칩 칸 (둘이 한 열씩) */
  const row = (label, chips) => {
    const cell = make('div', 'chips');
    cell.append(...chips);
    return [make('span', 'label', label), cell];
  };
  const parts = [];
  // 옵션 바 (옵션이 있거나 '옵션 없음'·잘못 쓴 힌트가 있을 때)
  if (line.label || line.chips.length || line.message) {
    const chips = line.chips.map((c) => make('span', c.kind ? `flag ${c.kind}` : 'flag', c.text));
    if (line.message) chips.push(make('span', 'msg', line.message));
    parts.push(...row(line.label, chips));
  }
  // 인자 줄
  if (line.arg) parts.push(...row(line.arg.label, [make('span', 'flag arg', line.arg.text)]));
  el.replaceChildren(...parts);
}
