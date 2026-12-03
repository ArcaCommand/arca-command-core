import css from './style.css?inline';
import { THEME_CSS, KEY_HINT_CSS, renderKeyHint } from 'arca-command-client/theme';
import { createKeyRouter } from '../../../platform/ime-keys.js';
import { stopKeyLeaks } from '../../../platform/dom.js';
import { twemoji } from '../twemoji.js';
import { FLAG_LINE_CSS, createFlagLine, renderFlagLine } from '../flag-line.js';
import { createHost, applyHostTheme } from '../../config.js';

/**
 * @typedef {object} PickerOptions
 * @property {string} name          호스트 표시(startCommands의 hostAttribute)·요소 id에 쓸 이름. 예: 'emoji-picker'
 * @property {string} title         대화 상자 이름 (접근성)
 * @property {string} [placeholder] full 모드 검색창 안내
 * @property {string} emptyText     후보가 없을 때 상태 표시줄
 * @property {(active: boolean) => string} listHint  inline 모드 상태 표시줄의 키 안내. active: 강조된 후보가 있는지
 * @property {(item: any) => string} [glyph]      칸·줄에 그릴 이모지 (기본: item.glyph). 여럿이면 앞의 셋까지 그린다
 * @property {(item: any, emoji: string) => Node | null} [picture]  칸·줄에 glyph 대신 그릴 이미지 (예: 멤버 프로필 사진).
 *   emoji는 glyph의 첫 이모지다. null이면 glyph를 그린다
 * @property {(item: any) => string} [detail]     inline 줄의 이름 뒤에 흐리게 붙일 글자 (예: @계정)
 * @property {number} [columns]     full 모드 그리드의 열 수 (기본 8)
 * @property {(path: EventTarget[]) => boolean} [keepOpen]  피커 밖을 눌러도 닫지 않을 곳인지 (누른 곳의 composedPath).
 *   피커를 띄운 쪽의 화면을 누르면서 피커는 그대로 둘 때 쓴다 (예: 대화문 에디터의 멤버 칩)
 *
 *
 * 후보 한 칸. 검색 결과를 이 모양으로 넘긴다
 * @typedef {object} PickerResult
 * @property {any} item              고르면 onPick으로 돌려줄 값
 * @property {string} name           칸·줄에 보일 이름
 * @property {string} label          접근성 이름·full 모드 상태 표시줄에 보일 전체 이름
 * @property {string} [chip]         inline 줄의 이름 뒤에 붙일 맞은 별명 등
 * @property {[number, number] | null} [hit]  강조할 맞은 글자 [시작, 길이] (chip이 있으면 chip 안, 없으면 name 안)
 *
 * 제목으로 묶은 후보 (full 모드)
 * @typedef {object} PickerGroup
 * @property {string} name
 * @property {PickerResult[]} results
 */

/**
 * 후보 피커. 커서 아래 후보 목록(inline)과 검색창·그리드(full)를 그린다. 명령어 목록·멤버 피커·환율 결과 등이 함께 쓴다.
 * Shadow DOM 안에 그려 사이트 CSS·단축키의 영향을 받지 않게 한다.
 *
 * - inline 모드(`/e 키워드`): 검색창 없이 후보를 목록(한 줄에 하나)으로 보인다.
 *   실제 포커스는 에디터에 두고 강조(active)만 옮긴다. 키 입력은 command.js가 에디터에서 받아 tab()/arrow()/pick()으로 넘긴다.
 * - full 모드(`/e` + Enter): 검색창과 그리드. 검색어가 없으면 기수·유닛 제목으로 묶어 보인다(setGroups).
 *   포커스가 검색창으로 옮겨 가고, 키 입력을 피커가 직접 처리한다.
 *
 * active가 -1이면 아무 후보도 강조되지 않은 상태(포커스가 에디터·검색창에 있는 상태)다.
 * 그룹 뷰에서는 한 멤버가 여러 그룹에 나올 수 있으므로 results·active는 멤버가 아니라 칸의 순서다.
 */
export class Picker {
  /**
   * @param {PickerOptions} options
   * @param {object} handlers
   * @param {(item: any) => void} handlers.onPick
   * @param {(reason: 'escape' | 'outside') => void} handlers.onClose
   * @param {(query: string) => void} handlers.onQuery full 모드 검색창 입력
   */
  constructor(options, handlers) {
    this.options = { glyph: (item) => item.glyph ?? '', columns: 8, placeholder: '', ...options };
    this.columns = this.options.columns;
    this.handlers = handlers;
    /** @type {'inline' | 'full' | null} */
    this.mode = null;
    /** 칸 순서대로 편 후보 @type {PickerResult[]} */
    this.results = [];
    /** 칸 요소 (results와 같은 순서) @type {HTMLElement[]} */
    this.cells = [];
    /** 그리드에서 각 칸의 줄·열. 줄은 그룹을 넘어 이어 센다 @type {{ row: number, col: number }[]} */
    this.cellPos = [];
    this.active = -1;
    /** 위아래로 이어 움직일 때 지키는 열. 다른 이동을 하면 비운다 @type {number | null} */
    this.wantCol = null;

    this.host = createHost(this.options.name);
    const root = this.host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${THEME_CSS}${css}${FLAG_LINE_CSS}${KEY_HINT_CSS}</style>
      <div class="picker" role="dialog">
        <input class="search" type="text" aria-label="검색" autocomplete="off" spellcheck="false">
        <div class="body" role="listbox"></div>
        <div class="status"></div>
      </div>`;
    this.panel = root.querySelector('.picker');
    this.input = root.querySelector('.search');
    this.body = root.querySelector('.body');
    this.status = root.querySelector('.status');
    /** 옵션 바 (ui/flag-line.js). 목록과 상태 표시줄 사이 */
    this.flagLine = createFlagLine();
    this.status.before(this.flagLine);
    this.panel.hidden = true;
    this.panel.setAttribute('aria-label', this.options.title);
    this.input.placeholder = this.options.placeholder;
    this.host.style.setProperty('--acc-cols', String(this.columns));

    // 후보를 눌러도 에디터·검색창의 포커스가 빠지지 않게 한다
    this.body.addEventListener('mousedown', (e) => e.preventDefault());
    this.body.addEventListener('click', (e) => {
      const cell = e.target.closest('[data-index]');
      if (cell) this.pick(Number(cell.dataset.index));
    });
    // 그리드 칸의 이름은 작게 줄여 보이므로 마우스를 올린 칸의 전체 이름을 상태 표시줄에 보인다
    this.body.addEventListener('mousemove', (e) => {
      const cell = e.target.closest('[data-index]');
      if (cell && this.mode === 'full') this.showLabel(Number(cell.dataset.index));
    });
    this.body.addEventListener('mouseleave', () => this.renderStatus());

    // 검색창에 한글을 치다 바로 Tab·Enter를 누르면 조합 중인 키로 들어오므로, 조합이 끝난 뒤 처리한다
    const keys = createKeyRouter({
      handle: (key, shift) => this.handleInputKey(key, shift),
      willHandle: (key) => key === 'Tab' || key === 'Enter' || key === 'Escape',
      beforeDeferred: () => this.handlers.onQuery(this.input.value),
    });
    this.input.addEventListener('input', () => this.handlers.onQuery(this.input.value));
    this.input.addEventListener('compositionend', () => keys.onCompositionEnd());
    // 피커 안의 키 입력이 사이트·다른 확장의 단축키로 새지 않게 window에서 먼저 받는다.
    // 그래서 검색창의 keydown도 검색창이 아니라 여기서 처리한다 (platform/dom.js 설명 참고)
    this.releaseKeys = stopKeyLeaks(this.host, (e) => {
      if (e.composedPath()[0] === this.input && !e.ctrlKey && !e.altKey && !e.metaKey) keys.onKeyDown(e);
    });

    this.onDocMouseDown = (e) => {
      if (!this.mode) return;
      const path = e.composedPath();
      if (!path.includes(this.host) && !this.options.keepOpen?.(path)) this.close('outside');
    };
    // full 모드에서 에디터(Froala)가 포커스를 되찾아 가면 검색창으로 되돌린다.
    // 사용자가 바깥을 누른 경우는 mousedown에서 먼저 닫히므로 여기까지 오지 않는다
    this.onDocFocusIn = (e) => {
      if (this.mode === 'full' && !e.composedPath().includes(this.host)) this.focusInput();
    };
  }

  /**
   * 이름(접근성)과 검색창 안내를 바꾼다. 한 피커로 여러 명령어의 목록을 보일 때 쓴다
   * @param {string} title @param {string} [placeholder]
   */
  setTitle(title, placeholder = '') {
    this.options.title = title;
    this.options.placeholder = placeholder;
    this.panel.setAttribute('aria-label', title);
    this.input.placeholder = placeholder;
  }

  /** full 모드 검색창에 포커스를 둔다 */
  focusInput() {
    if (this.mode !== 'full') return;
    if (this.host.shadowRoot.activeElement !== this.input) this.input.focus({ preventScroll: true });
  }

  /**
   * full 모드인데 키가 피커 밖(에디터 등)으로 들어왔을 때 호출한다.
   * 피커 키로 처리하고 포커스를 검색창으로 되돌린다. 처리했으면 true
   * @param {KeyboardEvent} e
   */
  handleStrayKey(e) {
    if (this.mode !== 'full' || e.isComposing || e.keyCode === 229) return false;
    const handled = this.handleInputKey(e.key === 'NumpadEnter' ? 'Enter' : e.key, e.shiftKey);
    if (handled) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    this.focusInput();
    return handled;
  }

  get isOpen() {
    return this.mode !== null;
  }

  /** 목록(inline)인지 그리드(full)인지 */
  get isList() {
    return this.mode === 'inline';
  }

  /**
   * @param {'inline' | 'full'} mode
   * @param {DOMRect} anchor 커맨드 글자의 위치. 이 아래(공간이 없으면 위)에 띄운다
   * @param {string} [query] full 모드 검색창의 처음 값
   */
  open(mode, anchor, query = '') {
    if (!this.host.isConnected) document.body.append(this.host);
    applyHostTheme(this.host);
    if (this.mode !== mode) {
      this.mode = mode;
      this.panel.dataset.layout = mode === 'inline' ? 'list' : 'grid';
      this.input.hidden = mode !== 'full';
      this.input.value = query;
      document.addEventListener('mousedown', this.onDocMouseDown, true);
      document.addEventListener('focusin', this.onDocFocusIn, true);
    }
    this.panel.hidden = false;
    this.place(anchor);
    if (mode === 'full') {
      this.focusInput();
      // Enter의 keyup 등에서 에디터가 포커스를 다시 가져가는 경우에 대비한다
      requestAnimationFrame(() => this.focusInput());
    }
  }

  /** 점수순 후보를 보인다 @param {PickerResult[]} results */
  setResults(results) {
    this.render([{ name: '', results }]);
  }

  /** 기수·유닛 제목으로 묶은 후보를 보인다 (full 모드, 검색어가 없을 때) @param {PickerGroup[]} groups */
  setGroups(groups) {
    this.render(groups.filter((g) => g.results.length));
  }

  /** @param {PickerGroup[]} groups */
  render(groups) {
    this.results = [];
    this.cells = [];
    this.cellPos = [];
    this.active = -1;
    const nodes = [];
    let row = 0;
    for (const group of groups) {
      if (group.name && !this.isList) nodes.push(el('div', 'sec', group.name));
      const box = this.isList ? null : el('div', 'grid');
      group.results.forEach((result, i) => {
        const index = this.results.length;
        const cell = this.isList ? listRow(result, this.options) : gridCell(result, this.options);
        cell.dataset.index = String(index);
        cell.id = `acc-${this.options.name}-${index}`;
        this.results.push(result);
        this.cells.push(cell);
        if (box) {
          this.cellPos.push({ row: row + Math.floor(i / this.columns), col: i % this.columns });
          box.append(cell);
        } else {
          nodes.push(cell);
        }
      });
      if (box) {
        nodes.push(box);
        row += Math.ceil(group.results.length / this.columns);
      }
    }
    this.body.replaceChildren(...nodes);
    this.body.scrollTop = 0;
    this.body.removeAttribute('aria-activedescendant');
    this.renderStatus();
  }

  close(reason) {
    if (!this.mode) return;
    this.mode = null;
    this.panel.hidden = true;
    renderFlagLine(this.flagLine, null);
    this.results = [];
    this.cells = [];
    this.cellPos = [];
    this.active = -1;
    document.removeEventListener('mousedown', this.onDocMouseDown, true);
    document.removeEventListener('focusin', this.onDocFocusIn, true);
    if (reason) this.handlers.onClose(reason);
  }

  /** 닫고 페이지에서 떼어 낸다 (기능을 끌 때·HMR로 다시 실행할 때) */
  destroy() {
    this.close();
    this.releaseKeys();
    this.host.remove();
  }

  /**
   * 옵션 바를 바꾼다. 닫으면 지워지므로 열 때마다 다시 넣는다
   * @param {import('../flag-line.js').FlagLine | null} line null이면 숨긴다
   */
  setFlags(line) {
    renderFlagLine(this.flagLine, line);
  }

  /** 강조된 후보, 없으면 첫 후보. 후보가 없으면 null */
  get current() {
    return this.results[this.active >= 0 ? this.active : 0]?.item ?? null;
  }

  /** 강조할 후보가 있으면 그것을, 없으면 첫 후보를 고른다. 고를 후보가 없으면 false */
  pick(index = this.active >= 0 ? this.active : 0) {
    const result = this.results[index];
    if (!result) return false;
    this.handlers.onPick(result.item);
    return true;
  }

  /** Tab: 다음 후보로. Shift+Tab: 이전 후보로. 둘 다 끝에서 반대쪽 끝으로 순환하고, 강조가 없으면 첫·마지막 후보부터 */
  tab(back) {
    if (!this.results.length) return;
    const n = this.results.length;
    if (back) this.setActive(this.active <= 0 ? n - 1 : this.active - 1);
    else this.setActive(this.active < 0 ? 0 : (this.active + 1) % n);
  }

  /** 방향키로 후보를 옮긴다. 처리하지 않을 키거나 강조된 후보가 없으면 false */
  arrow(key) {
    if (this.active < 0) return false;
    if (this.isList) {
      // 목록은 위아래만 쓴다. 좌우는 에디터 커서 이동으로 넘긴다
      if (key === 'ArrowUp') this.setActive(this.active - 1);
      else if (key === 'ArrowDown') this.setActive(Math.min(this.active + 1, this.results.length - 1));
      else return false;
      return true;
    }
    if (key === 'ArrowLeft') this.setActive(Math.max(this.active - 1, 0));
    else if (key === 'ArrowRight') this.setActive(Math.min(this.active + 1, this.results.length - 1));
    else {
      // 짧은 줄을 지나도 처음 열로 돌아오도록, 위아래로 이어 움직이는 동안은 처음 열을 기억한다
      const col = this.wantCol ?? this.cellPos[this.active].col;
      this.setActive(this.verticalTarget(key === 'ArrowUp' ? -1 : 1, col));
      this.wantCol = col;
    }
    return true;
  }

  /**
   * 그리드에서 위(-1)·아래(1) 줄의 col 열 칸. 그룹 제목을 넘어가도 열을 유지하고,
   * 그 줄이 짧으면 줄의 마지막 칸으로 간다. 맨 윗줄에서 위로 가면 -1(강조 해제), 맨 아랫줄에서 아래로는 그대로.
   */
  verticalTarget(dir, col) {
    const { row } = this.cellPos[this.active];
    const target = row + dir;
    let best = -1;
    this.cellPos.forEach((p, i) => {
      if (p.row === target && p.col <= col) best = i;
    });
    if (best >= 0) return best;
    return dir < 0 ? -1 : this.active;
  }

  /** @param {number} index @param {boolean} [reveal] 강조한 칸이 보이게 스크롤할지 (목록을 리렌더한 뒤 강조만 되살릴 때는 false) */
  setActive(index, reveal = true) {
    this.wantCol = null;
    this.cells[this.active]?.classList.remove('active');
    this.active = Math.max(-1, Math.min(index, this.results.length - 1));
    const cell = this.cells[this.active];
    if (cell) {
      cell.classList.add('active');
      if (reveal) cell.scrollIntoView({ block: 'nearest' });
      this.body.setAttribute('aria-activedescendant', cell.id);
    } else {
      this.body.removeAttribute('aria-activedescendant');
      // 강조를 풀면 그룹 뷰는 맨 위로 돌아간다
      if (index < 0) this.body.scrollTop = 0;
    }
    this.renderStatus();
  }

  showLabel(index) {
    const r = this.results[index];
    if (!r) return;
    const emojis = splitEmoji(this.options.glyph(r.item));
    const picture = this.options.picture?.(r.item, emojis[0] ?? '');
    this.status.replaceChildren(...(picture ? [picture] : emojis.map(twemoji)), ' ', el('b', '', r.label));
  }

  renderStatus() {
    // 좁은 목록은 키 이름 대신 기호(↵ ⇥ esc)로 보인다
    const compact = this.isList;
    if (!this.results.length) {
      renderKeyHint(this.status, this.options.emptyText, { compact });
    } else if (this.isList) {
      // 목록은 줄마다 이름이 보이므로 상태 표시줄에는 키 안내만 둔다
      renderKeyHint(this.status, this.options.listHint(this.active >= 0), { compact });
    } else if (this.active >= 0) {
      this.showLabel(this.active);
    } else {
      renderKeyHint(this.status, 'Enter 첫 후보 · Tab 후보 선택 · Esc 닫기');
    }
  }

  /** full 모드 검색창의 키 처리. 처리했으면 true */
  handleInputKey(key, shift) {
    switch (key) {
      case 'Escape':
        this.close('escape');
        return true;
      case 'Enter':
        this.pick();
        return true;
      case 'Tab':
        // 후보가 없어도 Tab이 피커 밖으로 포커스를 옮기지 않게 먹는다
        this.tab(shift);
        return true;
      case 'ArrowDown':
        if (this.active < 0) {
          this.setActive(0);
          return true;
        }
        return this.arrow(key);
      case 'ArrowUp':
      case 'ArrowLeft':
      case 'ArrowRight':
        return this.arrow(key);
      default:
        return false;
    }
  }

  /** @param {DOMRect} anchor */
  place(anchor) {
    const margin = 8;
    const { offsetWidth: w, offsetHeight: h } = this.panel;
    const left = Math.max(margin, Math.min(anchor.left, innerWidth - w - margin));
    let top = anchor.bottom + 4;
    if (top + h > innerHeight - margin && anchor.top - h - 4 >= margin) top = anchor.top - h - 4;
    this.panel.style.left = `${left}px`;
    this.panel.style.top = `${top}px`;
  }
}

/** @param {string} tag @param {string} className @param {string} [text] */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;

/** 이모지 문자열을 보이는 글자 단위로 나눈다. ZWJ 조합(👯‍♀️)·변형 선택자(❤️)는 하나로 센다 */
function splitEmoji(text) {
  return segmenter ? Array.from(segmenter.segment(text), (s) => s.segment) : [text];
}

/**
 * 이모지 이미지 자리. 개수에 따라 배치가 다르다 (style.css의 .gl).
 * 1개 가운데 · 2개 왼쪽 아래→오른쪽 위 · 3개 같은 대각선 위. 넷 이상은 앞의 셋만 그린다.
 * Windows 글꼴이 못 그리는 이모지가 있어 twemoji 이미지로 그린다 (ui/twemoji.js).
 * picture가 이미지를 주면(멤버 프로필 사진 등) 가운데에 그것 하나를 그린다.
 * @param {any} item @param {PickerOptions} options
 */
function glyph(item, options) {
  const parts = splitEmoji(options.glyph(item));
  const picture = options.picture?.(item, parts[0] ?? '');
  if (picture) {
    const box = el('span', 'gl n1');
    box.setAttribute('aria-hidden', 'true');
    const slot = el('span', '');
    slot.append(picture);
    box.append(slot);
    return box;
  }
  const box = el('span', `gl n${Math.min(parts.length, 3)}`);
  box.setAttribute('aria-hidden', 'true');
  box.append(...parts.slice(0, 3).map(twemoji));
  return box;
}

/** 이름에서 맞은 글자를 강조한다 @param {string} text @param {[number, number] | null} hit */
function highlighted(text, hit) {
  if (!hit) return [text];
  const [start, len] = hit;
  return [text.slice(0, start), el('mark', '', text.slice(start, start + len)), text.slice(start + len)];
}

/** @param {PickerResult} r @param {PickerOptions} options */
function listRow(r, options) {
  const row = el('button', 'row');
  row.type = 'button';
  row.tabIndex = -1;
  row.setAttribute('role', 'option');
  row.setAttribute('aria-label', r.label);
  const name = el('span', 'name');
  name.append(...highlighted(r.name, r.chip ? null : r.hit));
  row.append(glyph(r.item, options), name);
  const detail = options.detail?.(r.item);
  if (detail) row.append(el('span', 'detail', detail));
  if (r.chip) {
    const chip = el('span', 'chip');
    chip.append(...highlighted(r.chip, r.hit));
    row.append(chip);
  }
  return row;
}

/** @param {PickerResult} r @param {PickerOptions} options */
function gridCell(r, options) {
  const cell = el('button', 'cell');
  cell.type = 'button';
  cell.tabIndex = -1;
  cell.title = r.label;
  cell.setAttribute('role', 'option');
  cell.setAttribute('aria-label', r.label);
  cell.append(glyph(r.item, options), el('span', 'label', r.name));
  return cell;
}

