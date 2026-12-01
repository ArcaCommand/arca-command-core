import css from './style.css?inline';
import { THEME_CSS } from 'arca-command-client/theme';
import { stopKeyLeaks } from '../../platform/dom.js';
import { error } from '../../platform/log.js';
import { createHost, applyHostTheme } from '../config.js';

/**
 * 명령어를 쓸 수 있는 곳(SettingsItem.places)의 기본 이름과 풀이(마우스를 올리면 보임). 스크립트가 placeLabels로 바꿀 수 있다.
 * 이 순서대로 모두 보이고, 안 되는 곳은 ✕로 보인다
 */
const PLACES = {
  body: { label: '본문', title: 'HTML을 넣을 수 있는 입력 칸' },
  comment: { label: '댓글', title: '글자만 넣는 입력 칸' },
  palette: { label: '명령어 입력', title: '입력칸이 아닌 곳에서 / 를 누르면 뜨는 입력창 (모든 화면)' },
};

/**
 * 스크립트 안 왼쪽 목록의 묶음. 이 순서대로 제목을 두고 그 아래에 기능을 늘어놓는다(목록 순서 = ↑↓ 순서).
 * 기능이 없는 묶음은 제목도 그리지 않는다
 * @type {{ key: string, label: string, test: (f: Item) => boolean }[]}
 */
const GROUPS = [
  { key: 'command', label: '명령어', test: (f) => !f.library && !f.libraries },
  { key: 'module', label: '의존 모듈', test: (f) => !!f.library },
  { key: 'libraries', label: '라이브러리', test: (f) => !!f.libraries },
];

/** 왼쪽 목록의 `라이브러리` 항목 id (스크립트의 기능 id와 겹치지 않게) */
const LIBRARIES_ID = '#libraries';

/**
 * 스크립트의 왼쪽 목록 항목: 기능과, 라이브러리를 제공하거나 필요로 하면 `라이브러리` 항목 하나
 * @param {Script} script @returns {Item[]}
 */
function itemsOf(script) {
  const info = script.libraries?.();
  if (!info || (!info.provides.length && !info.requires.length)) return script.items;
  return [...script.items, { id: LIBRARIES_ID, name: '라이브러리', libraries: info }];
}

/** 왼쪽 목록에 보이는 순서 @param {Script} script */
const listOrder = (script) => {
  const items = itemsOf(script);
  return GROUPS.flatMap((g) => items.filter(g.test));
};

/** 필요한 라이브러리 중 쓸 수 없는 것의 수 (선택 의존은 빼고) @param {Script} script */
function unmetCount(script) {
  return script.libraries?.()?.requires.filter((r) => !r.optional && r.status !== 'ready').length ?? 0;
}

/** 서비스 상태를 보일 글자 @param {import('./index.js').LibraryRequirement} r */
function statusText(r) {
  if (r.status === 'ready') return `✓ v${r.have}`;
  if (r.status === 'version') return `⚠ 버전 낮음 (v${r.have})`;
  return '⚠ 없음';
}

/**
 * 설정 화면. 화면 중앙의 대화상자로, Shadow DOM 안에 그린다 (settings/index.js).
 * 위에 스크립트 탭(registerSettings로 등록한 스크립트 하나에 탭 하나),
 * 그 아래 왼쪽에 고른 스크립트의 기능 목록(명령어·의존 모듈 묶음), 오른쪽에 고른 기능의 켜기/끄기와 세부 설정·동작을 보인다.
 * 값은 스크립트의 read로 읽고, 바꾸면 스크립트의 setEnabled·setOption·reset을 부른 뒤 다시 그린다(저장과 적용은 스크립트가 한다).
 * Esc·바깥 클릭·닫기 버튼으로 닫는다. 스크립트 탭은 ←→, 왼쪽 목록은 ↑↓로 옮겨 다닌다.
 *
 * @typedef {import('./index.js').SettingsScript} Script
 * @typedef {import('./index.js').SettingsItem} Item
 */
export class SettingsPanel {
  /** @param {Script[]} scripts 등록된 스크립트 (등록부의 배열 그대로. 그릴 때마다 본다) */
  constructor(scripts) {
    this.scripts = scripts;
    this.isOpen = false;
    /** 위 탭에서 고른 스크립트 */
    this.script = scripts[0];
    /** 스크립트마다 오른쪽에 보이는 기능 id. 스크립트를 바꿨다 돌아오면 보던 기능을 되살린다 @type {Map<string, string>} */
    this.selectedBy = new Map();
    /** 그릴 때 읽은 값 @type {import('./index.js').SettingsState} */
    this.state = { enabled: {}, options: {}, custom: {} };
    /** @type {Element | null} */
    this.returnFocus = null;
    /** 실행 중인 동작 버튼 (`스크립트/기능/동작`) @type {Set<string>} */
    this.busy = new Set();

    this.host = createHost('settings-panel');
    this.root = this.host.attachShadow({ mode: 'open' });
    this.root.innerHTML = `<style>${THEME_CSS}${css}</style>
      <div class="backdrop" hidden>
        <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="aha-settings-title">
          <header class="head">
            <h2 id="aha-settings-title" class="title">설정</h2>
            <button type="button" class="close" aria-label="닫기">✕</button>
          </header>
          <div class="scripts" role="tablist" aria-label="스크립트"></div>
          <div class="body">
            <nav class="nav" role="tablist" aria-orientation="vertical" aria-label="기능"></nav>
            <section class="detail" role="tabpanel"></section>
          </div>
          <footer class="foot">
            <span class="note" role="status">바꾸면 바로 적용됩니다</span>
            <button type="button" class="reset-all" title="고른 스크립트의 켜기/끄기·세부 설정을 모두 지웁니다">이 스크립트 모두 기본값으로</button>
          </footer>
        </div>
      </div>`;
    this.backdrop = this.root.querySelector('.backdrop');
    this.dialog = this.root.querySelector('.dialog');
    this.scriptBar = this.root.querySelector('.scripts');
    this.nav = this.root.querySelector('.nav');
    this.detail = this.root.querySelector('.detail');
    this.resetAll = this.root.querySelector('.reset-all');
    this.note = this.root.querySelector('.note');

    this.root.querySelector('.close').addEventListener('click', () => this.close());
    this.resetAll.addEventListener('click', () => this.after(this.script.reset()));
    // 바깥(어두운 배경)을 누르면 닫는다
    this.backdrop.addEventListener('mousedown', (e) => {
      if (e.target === this.backdrop) this.close();
    });
    this.scriptBar.addEventListener('click', (e) => {
      const tab = /** @type {HTMLElement} */ (e.target).closest('[data-script]');
      const script = tab && this.scripts.find((x) => x.id === tab.dataset.script);
      if (script) this.selectScript(script);
    });
    this.nav.addEventListener('click', (e) => {
      const tab = /** @type {HTMLElement} */ (e.target).closest('[data-id]');
      const item = tab && itemsOf(this.script).find((f) => f.id === tab.dataset.id);
      if (item) this.select(item);
    });
    this.detail.addEventListener('change', (e) => this.onChange(/** @type {HTMLInputElement | HTMLSelectElement} */ (e.target)));
    this.detail.addEventListener('click', (e) => {
      const target = /** @type {HTMLElement} */ (e.target);
      if (target.closest('.reset-one')) this.after(this.script.reset(this.selected.id));
      const action = /** @type {HTMLButtonElement | null} */ (target.closest('button.action'));
      if (action) this.runAction(this.selected, action);
      // 쓰는 모듈 칩: 같은 목록의 그 의존 모듈로 옮겨 간다
      const chip = /** @type {HTMLElement | null} */ (target.closest('[data-module]'));
      const module = chip && this.script.items.find((f) => f.id === chip.dataset.module);
      if (module) this.select(module);
      // 라이브러리를 쓰는·제공하는 스크립트 칩: 그 스크립트의 라이브러리 항목으로 옮겨 간다
      const link = /** @type {HTMLElement | null} */ (target.closest('[data-script-link]'));
      const other = link && this.scripts.find((x) => x.id === link.dataset.scriptLink);
      if (other) {
        this.selectedBy.set(other.id, LIBRARIES_ID);
        this.selectScript(other);
      }
      // 설치하기: 스크립트가 알린 주소 (http·https만 받는다)
      const install = /** @type {HTMLElement | null} */ (target.closest('[data-install]'));
      if (install?.dataset.install) window.open(install.dataset.install, '_blank', 'noopener');
    });

    // 대화상자 안의 키 입력이 사이트 단축키로 새지 않게 막는다. 체크·버튼·선택 상자의 기본 동작(Space·Enter·Tab·방향키)은 그대로 일어난다
    this.releaseKeys = stopKeyLeaks(this.host, (e) => this.onKeyDown(e));
  }

  /** @param {string} [scriptId] 이 스크립트의 탭을 연다 */
  open(scriptId) {
    const script = scriptId ? this.scripts.find((s) => s.id === scriptId) : null;
    if (script) this.script = script;
    if (!this.host.isConnected) document.body.append(this.host);
    applyHostTheme(this.host);
    if (!this.isOpen) {
      this.isOpen = true;
      this.returnFocus = document.activeElement;
    }
    this.render();
    this.backdrop.hidden = false;
    this.navTab(this.selected)?.focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.backdrop.hidden = true;
    const el = this.returnFocus;
    this.returnFocus = null;
    if (el instanceof HTMLElement && el !== document.body && el.isConnected) el.focus({ preventScroll: true });
  }

  /** 등록한 스크립트가 바뀌었을 때 (열려 있으면 다시 그린다) */
  refresh() {
    if (this.isOpen) this.render();
  }

  /**
   * 스크립트에 값을 바꿔 달라고 한 뒤 다시 그린다. 스크립트가 Promise를 돌려주면 끝난 뒤에
   * @param {void | Promise<void>} result
   */
  after(result) {
    if (result && typeof result.then === 'function') {
      result.then(() => this.refresh()).catch((e) => error(`설정 바꾸기 오류: ${this.script.id}`, e));
    } else {
      this.render();
    }
  }

  /**
   * 동작 버튼(SettingsItem.actions)을 누르면 실행하고 결과를 아래 안내에 보인다. 실행 중에는 버튼을 막는다
   * @param {Item} item @param {HTMLButtonElement} button
   */
  async runAction(item, button) {
    const script = this.script;
    const action = item.actions?.find((a) => a.key === button.dataset.action);
    const busyKey = action && `${script.id}/${item.id}/${action.key}`;
    if (!action || this.busy.has(busyKey)) return;
    this.busy.add(busyKey);
    button.disabled = true;
    this.note.textContent = action.busyText ?? `${action.label}…`;
    try {
      const message = await script.runAction(item.id, action.key);
      this.note.textContent = message || `${action.label}: 끝났습니다`;
    } catch (e) {
      error(`설정 동작 오류: ${script.id}/${item.id}/${action.key}`, e);
      this.note.textContent = `${action.label}: 실패했습니다 (${(e && e.message) || e})`;
    } finally {
      this.busy.delete(busyKey);
      // 그사이 다시 그렸으면 새 버튼을 푼다
      const current = /** @type {HTMLButtonElement | null} */ (this.root.querySelector(`button.action[data-action="${action.key}"]`));
      if (current) current.disabled = false;
    }
  }

  destroy() {
    this.close();
    this.releaseKeys();
    this.host.remove();
  }

  /** 오른쪽에 보이는 기능 (고른 스크립트에서) @returns {Item} */
  get selected() {
    const id = this.selectedBy.get(this.script.id);
    return itemsOf(this.script).find((f) => f.id === id) ?? listOrder(this.script)[0];
  }

  /** @param {Item} item */
  select(item) {
    this.selectedBy.set(this.script.id, item.id);
    this.render();
    this.navTab(item)?.focus({ preventScroll: true });
  }

  /** 위 탭에서 스크립트를 고른다. 그 스크립트에서 보던 기능이 다시 보인다 @param {Script} script */
  selectScript(script) {
    this.script = script;
    this.render();
    /** @type {HTMLElement | null} */ (this.scriptBar.querySelector(`[data-script="${script.id}"]`))?.focus({ preventScroll: true });
  }

  /** @param {Item} item @returns {HTMLElement | null} */
  navTab(item) {
    return this.nav.querySelector(`[data-id="${item.id}"]`);
  }

  /** @param {KeyboardEvent} e */
  onKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      this.close();
      return;
    }
    if (e.key === 'Tab') {
      this.trapFocus(e);
      return;
    }
    const target = /** @type {Element} */ (e.composedPath()[0]);
    if (!(target instanceof Element)) return;
    // 위 탭에서 ←→·Home·End로 스크립트를, 왼쪽 목록에서 ↑↓·Home·End로 기능을 옮긴다. 끝에서 반대쪽 끝으로 돈다
    if (this.scriptBar.contains(target)) {
      const next = cycle(this.scripts, this.script, e.key, 'ArrowRight', 'ArrowLeft');
      if (!next) return;
      e.preventDefault();
      this.selectScript(next);
    } else if (this.nav.contains(target)) {
      // 묶음 제목은 건너뛴다 (listOrder에는 기능만 있다)
      const next = cycle(listOrder(this.script), this.selected, e.key, 'ArrowDown', 'ArrowUp');
      if (!next) return;
      e.preventDefault();
      this.select(next);
    }
  }

  /** 오른쪽의 값을 바꿨을 때 @param {HTMLInputElement | HTMLSelectElement} el */
  onChange(el) {
    const { id } = this.selected;
    if (el.dataset.role === 'enabled') this.after(this.script.setEnabled(id, /** @type {HTMLInputElement} */ (el).checked));
    else if (el.dataset.option) {
      const value = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value;
      this.after(this.script.setOption(id, el.dataset.option, value));
    }
  }

  /** 지금 저장된 값으로 다시 그린다. 포커스는 같은 자리에 둔다 */
  render() {
    // 고른 스크립트가 빠졌으면(다시 실행 등) 첫 스크립트로. 하나도 없으면 닫는다
    if (!this.scripts.includes(this.script)) this.script = this.scripts[0];
    if (!this.script) {
      this.close();
      return;
    }
    this.state = this.script.read();
    const focused = /** @type {HTMLElement | null} */ (this.root.activeElement);
    const focusKey = focused?.dataset?.focusKey;

    this.scriptBar.replaceChildren(...this.scripts.map((x) => this.renderScriptTab(x)));
    this.nav.setAttribute('aria-label', `${this.script.name} 기능`);
    const all = itemsOf(this.script);
    this.nav.replaceChildren(
      ...GROUPS.flatMap((g) => {
        const items = all.filter(g.test);
        if (!items.length) return [];
        // 묶음 제목은 누를 수 없는 글자다
        const label = el('div', 'group-label', g.label);
        label.setAttribute('role', 'presentation');
        if (g.key !== 'libraries') label.append(el('span', 'group-count', String(items.length)));
        return [label, ...items.map((f) => this.renderTab(f))];
      }),
    );
    this.detail.replaceChildren(...this.renderDetail(this.selected));
    this.detail.setAttribute('aria-label', this.selected.name);
    this.resetAll.disabled = !this.script.items.some((f) => this.state.custom[f.id]);

    if (focusKey) /** @type {HTMLElement | null} */ (this.root.querySelector(`[data-focus-key="${focusKey}"]`))?.focus({ preventScroll: true });
  }

  /** 위 탭 하나 @param {Script} script */
  renderScriptTab(script) {
    const tab = el('button', 'script-tab');
    tab.type = 'button';
    tab.dataset.script = script.id;
    tab.dataset.focusKey = `script:${script.id}`;
    tab.setAttribute('role', 'tab');
    const current = script === this.script;
    tab.setAttribute('aria-selected', String(current));
    // 탭 줄 안에서는 ←→로 옮기므로 Tab으로는 고른 탭에만 들어간다
    tab.tabIndex = current ? 0 : -1;
    tab.append(script.name, el('span', 'script-version', `v${script.version}`));
    const unmet = unmetCount(script);
    if (unmet) {
      const warn = el('span', 'script-warn', '⚠');
      warn.title = `필요한 라이브러리 ${unmet}개를 쓸 수 없습니다`;
      tab.append(warn);
    }
    return tab;
  }

  /** 왼쪽 목록의 한 줄 @param {Item} f */
  renderTab(f) {
    const on = !!this.state.enabled[f.id];
    const tab = el('button', 'tab');
    tab.type = 'button';
    tab.dataset.id = f.id;
    tab.dataset.focusKey = `tab:${f.id}`;
    tab.setAttribute('role', 'tab');
    const current = f === this.selected;
    tab.setAttribute('aria-selected', String(current));
    // 목록 안에서는 ↑↓로 옮기므로 Tab으로는 고른 줄에만 들어간다
    tab.tabIndex = current ? 0 : -1;
    let state;
    if (f.libraries) {
      const unmet = unmetCount(this.script);
      state = unmet ? el('span', 'state warn', `⚠ ${unmet}`) : el('span', 'state', f.libraries.provides.length ? `제공 ${f.libraries.provides.length}` : '✓');
    } else {
      state = f.library ? el('span', 'state', '의존') : el('span', on ? 'state on' : 'state', on ? '켜짐' : '꺼짐');
    }
    tab.append(el('span', 'tab-name', shortName(f.name)), state);
    return tab;
  }

  /** 오른쪽 상세 @param {Item} f @returns {HTMLElement[]} */
  renderDetail(f) {
    if (f.libraries) return this.renderLibraries(f.libraries);
    const on = !!this.state.enabled[f.id];
    const out = [];

    const head = el('div', 'detail-head');
    head.append(el('h3', 'detail-title', f.name));
    // 의존 모듈은 스스로 켜고 끄지 않는다
    if (f.library) head.append(el('span', 'kind', '의존 모듈'));
    else head.append(this.renderSwitch({ checked: on, label: '사용', role: 'enabled', focusKey: 'enabled' }));
    out.push(head);

    if (f.description) out.push(el('p', 'desc', f.description));
    if (f.library) {
      out.push(...this.renderActions(f));
      // 의존 모듈도 세부 설정은 가질 수 있다
      if (!f.options?.length) return out;
    }
    // 명령어는 쓸 수 있는 곳만 보인다(적용 화면은 거기서 정해지므로 겹쳐 보이지 않는다). 그 밖의 기능은 적용 화면을 보인다
    const where = f.places ? renderPlaces(f.places, this.script.placeLabels) : el('p', 'where', `적용 화면: ${f.pagesText ?? ''}`);
    if (f.here === false) where.append(el('span', 'badge', '이 화면에서는 안 씀'));
    out.push(where);
    if (f.requires?.length) out.push(this.renderModules(f));

    if (!f.library) out.push(...this.renderActions(f));

    const options = f.options ?? [];
    if (options.length) {
      const values = this.state.options[f.id] ?? {};
      const list = el('div', on ? 'options' : 'options off');
      for (const opt of options) list.append(this.renderOption(opt, values[opt.key], on));
      out.push(el('h4', 'section', '세부 설정'), list);
      if (!on) out.push(el('p', 'hint', '기능을 켜면 세부 설정이 적용됩니다'));
    } else {
      out.push(el('p', 'hint', '세부 설정이 없는 기능입니다'));
    }

    const reset = el('button', 'reset-one', '이 기능만 기본값으로');
    reset.type = 'button';
    reset.disabled = !this.state.custom[f.id];
    out.push(reset);
    return out;
  }

  /**
   * `라이브러리` 항목의 상세: 필요한 것(상태·설치하기)과 제공하는 것(버전·쓰는 스크립트)
   * @param {import('./index.js').LibraryInfo} info @returns {HTMLElement[]}
   */
  renderLibraries(info) {
    const out = [];
    const head = el('div', 'detail-head');
    head.append(el('h3', 'detail-title', '라이브러리'));
    if (!this.script.items.length) head.append(el('span', 'kind', '라이브러리만 있는 스크립트'));
    out.push(head);
    out.push(el('p', 'desc', '스크립트끼리 주고받는 기능입니다. 아카커맨드가 이어 줍니다.'));

    if (info.requires.length) {
      out.push(el('h4', 'section', '필요한 것'));
      const list = el('div', 'libs');
      for (const r of info.requires) {
        const row = el('div', 'lib');
        row.append(el('code', 'lib-name', r.service), el('span', r.status === 'ready' ? 'lib-state ok' : 'lib-state bad', statusText(r)));
        const meta = el('div', 'lib-meta');
        const words = [r.name !== r.service ? r.name : '', r.version ? `v${r.version} 이상` : '', r.optional ? '없어도 됨' : ''].filter(Boolean);
        meta.append(words.join(' · '));
        if (r.provider) meta.append(this.renderScriptChip(r.provider));
        if (r.status !== 'ready' && r.installUrl) {
          const button = el('button', 'action', r.status === 'version' ? '업데이트하기' : '설치하기');
          button.type = 'button';
          button.dataset.install = r.installUrl;
          button.dataset.focusKey = `install:${r.service}`;
          meta.append(button);
        }
        row.append(meta);
        list.append(row);
      }
      out.push(list);
    }

    out.push(el('h4', 'section', '제공하는 것'));
    if (!info.provides.length) {
      out.push(el('p', 'hint', '이 스크립트가 다른 스크립트에 주는 라이브러리가 없습니다'));
      return out;
    }
    const list = el('div', 'libs');
    for (const p of info.provides) {
      const row = el('div', 'lib');
      row.append(el('code', 'lib-name', p.name), el('span', 'lib-state ok', `v${p.version}`));
      const meta = el('div', 'lib-meta');
      if (p.description) meta.append(p.description);
      meta.append(el('span', 'lib-users', p.users.length ? '쓰는 스크립트' : '쓰는 스크립트 없음'));
      for (const u of p.users) meta.append(this.renderScriptChip(u));
      row.append(meta);
      list.append(row);
    }
    out.push(list);
    return out;
  }

  /** 다른 스크립트 칩. 설정 탭이 있으면 누를 수 있다 @param {{ id: string, name: string }} who */
  renderScriptChip(who) {
    const known = this.scripts.some((x) => x.id === who.id && x !== this.script);
    if (!known) return el('span', 'module-chip static', who.name);
    const chip = el('button', 'module-chip', who.name);
    chip.type = 'button';
    chip.dataset.scriptLink = who.id;
    chip.dataset.focusKey = `script-link:${who.id}`;
    chip.title = `${who.name} 탭으로 옮겨 가기`;
    return chip;
  }

  /** 쓰는 의존 모듈 한 줄. 칩을 누르면 그 모듈로 옮겨 간다 @param {Item} f */
  renderModules(f) {
    const row = el('p', 'where', '쓰는 모듈:');
    for (const id of f.requires ?? []) {
      const module = this.script.items.find((x) => x.id === id);
      if (!module) continue;
      const chip = el('button', 'module-chip', shortName(module.name));
      chip.type = 'button';
      chip.dataset.module = id;
      chip.dataset.focusKey = `module:${id}`;
      chip.title = `${module.name} 설정으로 옮겨 가기`;
      row.append(chip);
    }
    return row;
  }

  /** 동작 버튼 목록 (없으면 빈 배열) @param {Item} f @returns {HTMLElement[]} */
  renderActions(f) {
    if (!f.actions?.length) return [];
    const list = el('div', 'options');
    for (const a of f.actions) {
      const row = el('div', 'action-row');
      const button = el('button', 'action', a.label);
      button.type = 'button';
      button.dataset.action = a.key;
      button.dataset.focusKey = `action:${a.key}`;
      button.disabled = this.busy.has(`${this.script.id}/${f.id}/${a.key}`);
      row.append(button);
      if (a.description) row.append(el('span', 'option-desc', a.description));
      list.append(row);
    }
    return [el('h4', 'section', '동작'), list];
  }

  /**
   * 세부 설정 한 줄
   * @param {import('./index.js').SettingOption} opt @param {any} value @param {boolean} enabled
   */
  renderOption(opt, value, enabled) {
    const row = el('div', 'option');
    const text = el('div', 'option-text');
    const id = `aha-opt-${opt.key}`;
    const label = el('label', 'option-label', opt.label);
    label.htmlFor = id;
    text.append(label);
    if (opt.description) text.append(el('span', 'option-desc', opt.description));
    row.append(text);

    if (opt.type === 'toggle') {
      row.append(this.renderSwitch({ checked: value, id, option: opt.key, focusKey: `opt:${opt.key}`, disabled: !enabled }));
    } else {
      const select = el('select', 'select');
      select.id = id;
      select.dataset.option = opt.key;
      select.dataset.focusKey = `opt:${opt.key}`;
      select.disabled = !enabled;
      for (const c of opt.choices ?? []) {
        const o = el('option', '', c.label);
        o.value = c.value;
        o.selected = c.value === value;
        select.append(o);
      }
      row.append(select);
    }
    return row;
  }

  /**
   * 켜기/끄기 스위치 (체크 상자에 스위치 모양을 입힌 것)
   * @param {{ checked: boolean, label?: string, id?: string, role?: string, option?: string, focusKey: string, disabled?: boolean }} o
   */
  renderSwitch(o) {
    const wrap = el('label', 'switch');
    const box = el('input', '');
    box.type = 'checkbox';
    box.setAttribute('role', 'switch');
    box.checked = o.checked;
    box.disabled = !!o.disabled;
    if (o.id) box.id = o.id;
    if (o.role) box.dataset.role = o.role;
    if (o.option) box.dataset.option = o.option;
    box.dataset.focusKey = o.focusKey;
    wrap.append(box, el('span', 'track'));
    if (o.label) wrap.append(el('span', 'switch-label', o.label));
    return wrap;
  }

  /** Tab이 대화상자 밖(사이트)으로 나가지 않게 처음·끝에서 반대쪽으로 돌린다 @param {KeyboardEvent} e */
  trapFocus(e) {
    const items = [...this.dialog.querySelectorAll('button, input, select')].filter(
      (x) => !(/** @type {HTMLButtonElement} */ (x).disabled) && /** @type {HTMLElement} */ (x).tabIndex >= 0,
    );
    if (!items.length) return;
    const current = this.root.activeElement;
    const first = /** @type {HTMLElement} */ (items[0]);
    const last = /** @type {HTMLElement} */ (items[items.length - 1]);
    if (e.shiftKey && (current === first || !current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (current === last || !current)) {
      e.preventDefault();
      first.focus();
    }
  }
}

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag @param {string} className @param {string} [text]
 * @returns {HTMLElementTagNameMap[K]}
 */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * 목록에서 지금 것의 다음·이전(끝에서 반대쪽 끝으로 돈다)·처음·끝. 옮길 키가 아니면 null
 * @template T @param {T[]} list @param {T} now @param {string} key @param {string} nextKey @param {string} prevKey
 */
function cycle(list, now, key, nextKey, prevKey) {
  const n = list.length;
  if (!n) return null;
  const i = list.indexOf(now);
  const next = { [nextKey]: i + 1, [prevKey]: i - 1, Home: 0, End: n - 1 }[key];
  return next === undefined ? null : list[(next + n) % n];
}

/** 목록에는 이름의 괄호(명령어 별명)를 빼고 보인다: `트위터 링크 (/tw, /x)` → `트위터 링크` @param {string} name */
function shortName(name) {
  return name.replace(/\s*\([^)]*\)\s*$/, '') || name;
}

/**
 * 명령어를 쓸 수 있는 곳 한 줄: 모든 곳을 늘어놓고 되는 곳은 ✓, 안 되는 곳은 흐린 ✕로 보인다
 * @param {import('../registry.js').Place[]} places @param {Script['placeLabels']} [labels] 스크립트가 바꾼 이름
 */
function renderPlaces(places, labels = {}) {
  const row = el('p', 'places', '쓸 수 있는 곳:');
  for (const [key, base] of Object.entries(PLACES)) {
    const { label, title } = labels[key] ?? base;
    const ok = places.includes(/** @type {any} */ (key));
    const chip = el('span', ok ? 'place on' : 'place off', `${ok ? '✓' : '✕'} ${label}`);
    chip.title = `${title}: ${ok ? '쓸 수 있습니다' : '쓸 수 없습니다'}`;
    row.append(chip);
  }
  return row;
}
