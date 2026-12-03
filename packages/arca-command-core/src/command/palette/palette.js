import css from './style.css?inline';
import { THEME_CSS, KEY_HINT_CSS, renderKeyHint } from 'arca-command-client/theme';
import { createKeyRouter } from '../../platform/ime-keys.js';
import { createHost, applyHostTheme } from '../config.js';
import { stopKeyLeaks } from '../../platform/dom.js';
import { listCommands, matchCommands, parseCommandLine, readSuggest } from '../registry.js';
import { parseArgs, remainingFlags, flagLine, flagText, argsText } from '../command-line.js';
import { FLAG_LINE_CSS, createFlagLine, renderFlagLine } from '../ui/flag-line.js';
import { drawPicture } from '../ui/picture.js';

/**
 * 화면 중앙의 명령어 팔레트. Shadow DOM 안에 그려 사이트 CSS·단축키의 영향을 받지 않게 한다.
 *
 * `/`로 시작하는 글자를 받아 이름이 맞는 명령어를 아래에 보인다. ↑↓로 고르고 Enter로 실행,
 * Tab은 고른 명령어 이름을 채운다. Esc·바깥 클릭·`/`를 지우면 닫힌다.
 *
 * 인자 후보(suggest)가 있는 명령어는 이름 뒤에 공백을 치면 목록이 후보로 바뀐다(후보 모드).
 * 후보 모드에서는 ↑↓·Tab으로 고르고 Enter로 그 후보를 넘겨 실행한다.
 * 고른 후보에 두 번째 단계 후보(options)가 둘 이상 있으면 목록이 그것으로 바뀌고(세부 모드), 거기서 고른 것으로 실행한다.
 * 세부 모드에서 Esc는 첫 단계로 돌아가고, 글자를 고치면 세부 모드를 끝낸다.
 *
 * 플래그(commands/command-line.js)가 있는 명령어는 이름 뒤에 `-`를 치면 목록이 그 플래그로 바뀐다(플래그 모드).
 * ↑↓로 고르고 Tab·Enter로 그 글자를 채운다. 플래그를 잘못 쓰면 실행하지 않는다.
 * 옵션은 목록과 상태 표시줄 사이의 옵션 바(ui/flag-line.js)에 칩으로 보인다: 이름을 고르는 중이면 강조한 명령어의 옵션,
 * 이름 뒤에서는 쓴 옵션(✓)·값을 기다리는 옵션·없는 옵션과 그 힌트. 칩에는 글자만 쓰고 설명은 `-`를 친 뒤의 목록이 보인다.
 */
export class Palette {
  /** @param {(error: unknown, command: import('../registry.js').CommandDef) => void} onError */
  constructor(onError) {
    this.onError = onError;
    this.isOpen = false;
    /** 지금 목록에 보이는 명령어 @type {import('../registry.js').CommandDef[]} */
    this.matches = [];
    /** 후보 모드의 명령어. 명령어 모드면 null @type {import('../registry.js').CommandDef | null} */
    this.suggesting = null;
    /** 후보 모드에서 목록에 보이는 후보 @type {import('../registry.js').Candidate[]} */
    this.suggestions = [];
    /** 마지막으로 호출한 suggest의 순번 */
    this.suggestSeq = 0;
    /** 후보 대신 보일 안내 (suggest가 { hint }를 돌려줬을 때) */
    this.hint = '';
    /** 세부 모드: 두 번째 단계 후보를 고르는 중인 첫 단계 후보와 그 순서. 아니면 null
     * @type {{ parent: import('../registry.js').Candidate, index: number } | null} */
    this.detailOf = null;
    /** 이름을 끝까지 친 명령어의 플래그·인자. 아니면 null @type {import('../command-line.js').ParsedArgs | null} */
    this.parsed = null;
    /** 플래그 모드에서 목록에 보이는 플래그. 아니면 null @type {import('../command-line.js').FlagSpec[] | null} */
    this.flagList = null;
    /** 플래그 모드의 명령어와 치는 중인 플래그 묶음 */
    this.flagTarget = null;
    this.flagToken = '';
    /** 마지막으로 그린 입력값. 바뀌면 강조를 첫 줄로 돌린다 */
    this.lastText = '';
    this.active = 0;
    /** 팔레트를 열기 전에 포커스가 있던 요소. Esc로 닫으면 돌려준다 @type {Element | null} */
    this.returnFocus = null;

    this.host = createHost('command-palette');
    const root = this.host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${THEME_CSS}${css}${FLAG_LINE_CSS}${KEY_HINT_CSS}</style>
      <div class="palette" role="dialog" aria-label="명령어 입력">
        <input class="input" type="text" aria-label="명령어" autocomplete="off" spellcheck="false">
        <div class="list" role="listbox"></div>
        <div class="status"></div>
      </div>`;
    this.panel = root.querySelector('.palette');
    this.input = root.querySelector('.input');
    this.list = root.querySelector('.list');
    this.status = root.querySelector('.status');
    /** 옵션 바 (ui/flag-line.js). 목록과 상태 표시줄 사이 */
    this.flagLine = createFlagLine();
    this.status.before(this.flagLine);
    this.panel.hidden = true;

    this.list.addEventListener('mousedown', (e) => e.preventDefault());
    this.list.addEventListener('click', (e) => {
      const row = e.target.closest('[data-index]');
      if (row) this.run(Number(row.dataset.index));
    });

    // 한글을 치다 바로 Enter·Tab을 누르면 조합 중인 키로 들어오므로, 조합이 끝난 뒤 처리한다
    const keys = createKeyRouter({
      handle: (key, shift) => this.handleKey(key, shift),
      willHandle: (key) => key === 'Enter' || key === 'Tab' || key === 'Escape',
      beforeDeferred: () => this.render(),
    });
    this.input.addEventListener('compositionend', () => keys.onCompositionEnd());
    this.input.addEventListener('input', () => {
      // `/`까지 지우면 명령어를 그만 치는 것으로 본다
      this.detailOf = null;
      if (!this.input.value.startsWith('/')) this.close(true);
      else this.render();
    });
    // 팔레트의 키 입력이 사이트·다른 확장의 단축키로 새지 않게 window에서 먼저 받는다.
    // 그래서 팔레트의 keydown도 입력 요소가 아니라 여기서 처리한다 (platform/dom.js 설명 참고)
    this.releaseKeys = stopKeyLeaks(this.host, (e) => {
      if (e.composedPath()[0] === this.input && !e.ctrlKey && !e.altKey && !e.metaKey) keys.onKeyDown(e);
    });

    this.onDocMouseDown = (e) => {
      if (this.isOpen && !e.composedPath().includes(this.host)) this.close(false);
    };
  }

  /** @param {string} [text] 팔레트의 처음 글자 */
  open(text = '/') {
    if (!this.host.isConnected) document.body.append(this.host);
    applyHostTheme(this.host);
    if (!this.isOpen) {
      this.isOpen = true;
      this.returnFocus = document.activeElement;
      document.addEventListener('mousedown', this.onDocMouseDown, true);
    }
    this.detailOf = null;
    this.panel.hidden = false;
    this.input.value = text;
    this.active = 0;
    this.input.focus({ preventScroll: true });
    this.input.setSelectionRange(text.length, text.length);
    this.render();
  }

  /** @param {boolean} [restoreFocus] 열기 전에 포커스가 있던 곳으로 돌려준다 */
  close(restoreFocus = false) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.detailOf = null;
    this.panel.hidden = true;
    this.input.blur();
    document.removeEventListener('mousedown', this.onDocMouseDown, true);
    const el = this.returnFocus;
    this.returnFocus = null;
    if (restoreFocus && el instanceof HTMLElement && el !== document.body && el.isConnected) el.focus({ preventScroll: true });
  }

  destroy() {
    this.close();
    this.releaseKeys();
    this.host.remove();
  }

  /** 등록된 명령어가 바뀌면 다시 맞춘다 */
  refresh() {
    if (this.isOpen) this.render();
  }

  /**
   * 입력한 글자에 맞는 명령어(후보 모드면 후보)를 보인다
   * @param {boolean} [received] 기다리던 후보가 막 왔다 (명령어·후보를 다시 구하지 않는다)
   */
  render(received = false) {
    const text = this.input.value;
    if (text !== this.lastText) this.active = 0;
    this.lastText = text;
    const line = parseCommandLine(text);
    const all = listCommands();
    // 세부 모드에서는 글자가 그대로이므로 명령어·첫 단계 후보를 다시 구하지 않는다
    if (!this.detailOf && !received) {
      this.matches = line ? matchCommands(all, line.name, line.hasArgs) : [];
      // 이름을 끝까지 치고 공백을 쳤으면 그 명령어의 인자 후보를 보인다
      const target = line?.hasArgs && this.matches.length === 1 ? this.matches[0] : null;
      this.parsed = target ? parseArgs(line.rest, target.flags) : null;
      // 플래그 묶음을 치는 중이면 더 칠 수 있는 플래그를 보인다
      const typing = this.parsed?.typing;
      this.flagList = typing?.kind === 'flags' ? remainingFlags(target.flags ?? [], this.parsed) : null;
      this.flagTarget = this.flagList ? target : null;
      this.flagToken = typing?.kind === 'flags' ? typing.token : '';
      const before = this.suggesting;
      this.suggesting = !this.flagList && !this.parsed?.error && target?.suggest ? target : null;
      this.requestSuggestions(before);
    }
    const shown = this.detailOf ? this.detailOf.parent.options : this.suggestions;
    const count = this.flagList ? this.flagList.length : this.suggesting ? shown.length : this.matches.length;
    this.active = Math.min(Math.max(this.active, 0), Math.max(count - 1, 0));

    const rows = this.flagList
      ? this.flagList.map((f) => makeRow(flagText(f), f.description, 'flag'))
      : this.suggesting
      ? shown.map((s) => {
          // 맞은 별명(chip)은 설명 앞에 둔다
          const detail = [s.chip, s.detail].filter(Boolean).join(' · ');
          const picture = drawPicture(this.suggesting?.picture, s.picture, [...(s.glyph ?? '')][0] ?? '');
          return picture
            ? makeRow(s.label, detail, 'suggestion', picture)
            : makeRow(`${s.glyph ? `${s.glyph} ` : ''}${s.label}`, detail, 'suggestion');
        })
      : this.matches.map((c) => makeRow(`/${c.name}${c.args ? ` ${argsText(c.args)}` : ''}`, c.paletteDescription ?? c.description, ''));
    rows.forEach((row, i) => {
      row.dataset.index = String(i);
      row.setAttribute('aria-selected', String(i === this.active));
    });
    this.list.replaceChildren(...rows);
    rows[this.active]?.scrollIntoView({ block: 'nearest' });

    // 옵션 바: 이름 뒤에서는 쓴 옵션, 이름을 고르는 중이면 강조한 명령어의 옵션
    const lineTarget = this.parsed ? this.matches[0] : this.matches[this.active];
    // 인자는 아직 치기 전(이름을 고르는 중, 옵션을 고르는 중)에만 보인다
    const showArgs = !this.parsed || !!this.flagList;
    renderFlagLine(
      this.flagLine,
      this.detailOf || !lineTarget ? null : flagLine(lineTarget.flags, this.parsed, { all: !this.parsed, args: showArgs ? lineTarget.args : undefined }),
    );

    const waiting = this.parsed?.waiting;
    let msg = '';
    if (!all.length) msg = '이 화면에서 쓸 수 있는 명령어가 없습니다';
    else if (this.detailOf) msg = `${this.detailOf.parent.label}: ↑↓·Tab 고르기 · Enter 실행 · Esc 뒤로`;
    else if (waiting && !count) msg = `${this.flagToken ? '공백 뒤 ' : ''}${waiting.value} 치기 · Esc 닫기`;
    // 잘못 쓴 힌트는 옵션 바에 있다
    else if (this.parsed?.error) msg = this.flagList?.length ? 'Backspace로 지우기 · Tab 다른 옵션 채우기 · Esc 닫기' : 'Backspace로 지우기 · Esc 닫기';
    else if (this.flagList) msg = count ? '↑↓ 고르기 · Tab·Enter 옵션 채우기 · Esc 닫기' : `이어서 치기 · ${moreText(this.flagTarget)}`;
    else if (this.suggesting) msg = count ? '↑↓·Tab 고르기 · Enter 실행 · Esc 닫기' : this.hint || `'${this.parsed.args}'에 맞는 후보가 없습니다`;
    else if (!count) msg = `'/${line?.name ?? ''}' 명령어가 없습니다`;
    else msg = '↑↓ 고르기 · Tab 이름 채우기 · Enter 실행 · Esc 닫기';
    renderKeyHint(this.status, msg);
    this.list.hidden = !count;
  }

  /** 고른 명령어의 이름을 채우고 인자 자리에 공백을 둔다 (후보가 있는 명령어는 후보 모드로 바뀐다). 인자가 없는 명령어는 공백을 두지 않는다 */
  fillName(c) {
    const line = parseCommandLine(this.input.value);
    const args = line?.args ?? '';
    this.input.value = takesArgs(c) || args ? `/${c.name} ${args}` : `/${c.name}`;
    this.render();
  }

  /**
   * 플래그 모드에서 i번째 플래그 글자를 채운다. 치던 묶음 뒤에 그 글자를 붙인다 (`-` → `-g `, `-g` → `-gs `).
   * 뒤에 칠 것(플래그 값·인자)이 있을 때만 공백도 붙인다. 인자가 없는 명령어는 붙이지 않는다
   */
  fillFlag(i) {
    const f = this.flagList?.[i];
    if (!f || !this.flagTarget) return;
    const space = f.value || takesArgs(this.flagTarget) ? ' ' : '';
    this.input.value = `${this.input.value}${f.key}${space}`;
    this.render();
  }

  /** 처리했으면 true @param {string} key @param {boolean} [shift] */
  handleKey(key, shift = false) {
    const n = this.detailOf
      ? this.detailOf.parent.options.length
      : this.flagList
      ? this.flagList.length
      : this.suggesting
      ? this.suggestions.length
      : this.matches.length;
    const move = (step) => {
      if (!n) return;
      this.active = (this.active + step + n) % n;
      this.render();
    };
    switch (key) {
      case 'Escape':
        if (this.detailOf) {
          // 첫 단계로 돌아가 고르던 후보를 다시 강조한다
          this.active = this.detailOf.index;
          this.detailOf = null;
          this.render();
        } else {
          this.close(true);
        }
        return true;
      case 'Enter':
        this.run(this.active);
        return true;
      case 'Tab':
        if (this.flagList) this.fillFlag(this.active);
        else if (this.suggesting) move(shift ? -1 : 1);
        else if (this.matches[this.active]) this.fillName(this.matches[this.active]);
        return true; // 넘기면 브라우저가 포커스를 팔레트 밖으로 옮긴다
      case 'ArrowUp':
      case 'ArrowDown':
        move(key === 'ArrowDown' ? 1 : -1);
        return true;
      default:
        return false;
    }
  }

  /**
   * 후보 모드면 명령어의 suggest를 호출한다. Promise면(다른 스크립트의 명령어) 받는 동안 같은 명령어의 앞 후보를 두고,
   * 받으면 리렌더한다. 그 사이 더 새로 호출한 것이 있으면 버린다
   * @param {import('../registry.js').CommandDef | null} before 앞서 후보를 보이던 명령어
   */
  requestSuggestions(before) {
    const seq = ++this.suggestSeq;
    const c = this.suggesting;
    const set = (r) => {
      const x = readSuggest(r);
      this.suggestions = x.candidates;
      this.hint = x.hint;
    };
    let result;
    try {
      result = c?.suggest?.({ args: this.parsed.args, flags: this.parsed.flags, view: 'palette' });
    } catch (e) {
      this.onError(e, c);
    }
    if (!result || typeof (/** @type {any} */ (result).then) !== 'function') {
      set(result);
      return;
    }
    if (before !== c) set(undefined);
    /** @type {Promise<any>} */ (result)
      .then((r) => {
        if (seq !== this.suggestSeq || !this.isOpen || this.suggesting !== c) return;
        set(r);
        this.render(true);
      })
      .catch((e) => this.onError(e, c));
  }

  /** 목록의 i번째 명령어(후보 모드면 i번째 후보로 명령어)를 실행한다. 팔레트를 먼저 닫는다 */
  run(i) {
    // 플래그 모드의 Enter는 플래그를 채운다. 인자가 없는 명령어는 플래그를 끝까지 쳤으면(`/foo -g`) 바로 실행한다
    if (this.flagList && (this.flagToken === '-' || takesArgs(this.flagTarget))) {
      this.fillFlag(i);
      return;
    }
    // 플래그를 잘못 썼으면 실행하지 않는다 (힌트는 상태 표시줄에 있다)
    if (this.parsed?.error) return;
    const line = parseCommandLine(this.input.value);
    // 플래그 모드에서 넘어왔으면 i는 플래그 순서이므로 그 명령어를 쓴다
    let c = this.flagList ? this.flagTarget : this.matches[i];
    let choice;
    if (this.detailOf) {
      c = this.suggesting;
      choice = this.detailOf.parent.options[i];
      if (!choice) return;
    } else if (this.suggesting) {
      c = this.suggesting;
      choice = this.suggestions[i];
      if (!choice) return; // 맞는 후보가 없으면 실행하지 않는다
      if ((choice.options?.length ?? 0) > 1) {
        // 두 번째 단계 후보를 고르게 한다
        this.detailOf = { parent: choice, index: i };
        this.active = 0;
        this.render();
        return;
      }
      if (choice.options?.length === 1) choice = choice.options[0];
    } else if (!c) {
      return;
    } else if (c.suggest) {
      // 후보를 골라야 하는 명령어는 이름만으로 실행하지 않고 후보 모드로 넘어간다
      this.fillName(c);
      return;
    }
    // 앞부분만 친 이름(`/he`)으로 실행했으면 인자는 이름 뒤의 글자 그대로다
    const { args, flags } = this.parsed ?? parseArgs(line?.rest ?? '', c.flags);
    this.close(true);
    Promise.resolve()
      .then(() => c.run?.({ args, flags, choice }))
      .catch((e) => this.onError(e, c));
  }
}

/**
 * 옵션을 다 쓴 뒤 상태 표시줄에 보일 이어 칠 것. 받는 것(검색어 [이름 | 기수 | 별명])은 옵션 바에 있으므로 다시 쓰지 않는다
 * @param {import('../registry.js').CommandDef | null} c
 */
const moreText = (c) => (c?.args ? `공백 뒤 ${c.args.label} 입력` : 'Enter 실행');

/** 이름 뒤에 인자를 받는 명령어인지 (후보·받는 것이 있으면). usage는 입력 필드에서만 보인다 @param {import('../registry.js').CommandDef} c */
const takesArgs = (c) => !!(c.suggest || c.args);

/** 목록의 한 줄 @param {string} nameText @param {string} descText @param {string} extraClass */
function makeRow(nameText, descText, extraClass, glyphEl) {
  const row = document.createElement('div');
  row.className = extraClass ? `row ${extraClass}` : 'row';
  row.setAttribute('role', 'option');
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = nameText;
  // 프로필 사진 등 이미지 요소는 이름 앞에 둔다
  if (glyphEl) name.prepend(glyphEl, ' ');
  const desc = document.createElement('span');
  desc.className = 'desc';
  desc.textContent = descText;
  row.append(name, desc);
  return row;
}
