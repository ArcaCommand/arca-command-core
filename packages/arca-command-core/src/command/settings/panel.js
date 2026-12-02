import css from './style.css?inline';
import { THEME_CSS } from 'arca-command-client/theme';
import { stopKeyLeaks } from '../../platform/dom.js';
import { error } from '../../platform/log.js';
import { createHost, applyHostTheme, getConfig } from '../config.js';
import { PROTOCOL } from 'arca-command-client/protocol';

/**
 * 명령어를 쓸 수 있는 곳(SettingsItem.places)의 기본 이름과 풀이(마우스를 올리면 보임). 스크립트가 placeLabels로 바꿀 수 있다.
 * 이 순서대로 모두 보이고, 안 되는 곳은 ✕로 보인다
 */
const PLACES = {
  body: { label: '본문', title: 'HTML을 넣을 수 있는 입력 칸' },
  comment: { label: '댓글', title: '글자만 넣는 입력 칸' },
  palette: { label: '명령어 입력', title: '입력칸이 아닌 곳에서 / 를 누르면 뜨는 입력창 (모든 화면)' },
};

/** 명령어 보기 왼쪽 목록의 `공통 설정` 항목 id (명령어 항목 id와 겹치지 않게) */
const COMMON_ID = '#common';
/** 라이브러리 보기 왼쪽 목록의 `없는 라이브러리` 항목 id (스크립트 id와 겹치지 않게) */
const MISSING_ID = '#missing';
/** 정보 보기 왼쪽 목록의 엔진 자신 항목 id (스크립트 id와 겹치지 않게) */
const SELF_ID = '#self';

/** @typedef {'command' | 'library' | 'info'} View */
/** @type {Record<View, string>} */
const VIEW_LABELS = { command: '명령어', library: '라이브러리', info: '정보' };

/** @param {Script} s */
const libsOf = (s) => {
  const info = s.libraries?.() ?? null;
  return info && (info.provides.length || info.requires.length) ? info : null;
};

/** 라이브러리 스크립트: 명령어·공통 설정 없이 라이브러리만 주고받는다. 명령어 보기의 스크립트 고르기에는 없고 라이브러리 보기에만 보인다 @param {Script} s */
const isLibraryScript = (s) => !s.items.length && !s.common?.length && !!libsOf(s);

/** 필요한 라이브러리 중 쓸 수 없는 것 (없어도 되는 것은 빼고) @param {Script} s */
const unmetOf = (s) => libsOf(s)?.requires.filter((r) => !r.optional && r.status !== 'ready') ?? [];

/** 명령어 보기 왼쪽 목록의 순서 (`공통 설정`이 있으면 맨 위) @param {Script} s @returns {string[]} */
const listOrder = (s) => [...(s.common?.length ? [COMMON_ID] : []), ...s.items.map((f) => f.id)];

/** 서비스 상태를 보일 글자 @param {import('./index.js').LibraryRequirement} r */
function statusText(r) {
  if (r.status === 'ready') return `✓ v${r.have}`;
  if (r.status === 'version') return `⚠ 버전 낮음 (v${r.have})`;
  return '⚠ 없음';
}

/**
 * 설정 화면. 화면 중앙의 대화상자로, Shadow DOM 안에 그린다 (settings/index.js).
 * 머리의 `명령어 | 라이브러리 | 정보`로 보기를 바꾼다(라이브러리를 주고받는 스크립트가 없으면 라이브러리를, 명령어 스크립트가 없으면 명령어를 뺀다).
 * - 명령어 보기: 위에 스크립트 고르기(드롭다운), 왼쪽에 `공통 설정`(있으면 맨 위, 구분선 아래로)과 명령어·기능 목록, 오른쪽에 고른 것의 켜기/끄기·세부 설정·동작.
 *   필요한 라이브러리를 쓸 수 없으면 드롭다운의 그 스크립트에 ⚠, 목록 아래에 라이브러리 보기로 가는 ⚠ 줄을 둔다.
 * - 라이브러리 보기: 왼쪽에 `없는 라이브러리`·라이브러리 스크립트·라이브러리를 주고받는 명령어 스크립트, 오른쪽에 제공하는 것·필요한 것·(라이브러리 스크립트의) 설정.
 * - 정보 보기: 왼쪽에 엔진 자신과 이어진 스크립트, 오른쪽에 버전·메시지 프로토콜 버전·호환성(엔진 자신은 새 버전 확인·바로 가기도). 아래 줄에 `버전 정보 복사`.
 *   메시지 프로토콜 버전이 달라 이어지지 않은 스크립트는 `⚠ 호환성`으로 보이고, 보기 전환의 `정보`에도 ⚠가 붙는다.
 * 값은 스크립트의 read로 읽고, 바꾸면 스크립트의 setEnabled·setOption·reset(공통 설정은 setCommonOption·resetCommon)을 호출한 뒤 리렌더한다(저장과 적용은 스크립트가 한다).
 * Esc·바깥 클릭·닫기 버튼으로 닫는다(드롭다운이 열려 있으면 드롭다운부터). 보기 전환은 ←→, 왼쪽 목록은 ↑↓로 옮겨 다닌다.
 * 스크립트 드롭다운: ↓↑·Enter·Space로 열고, 열린 동안 ↑↓·Tab으로 옮기며(끝에서 반대쪽 끝으로) Enter·Space·숫자 1~9로 고르고 Esc·바깥 클릭으로 닫는다.
 *
 * @typedef {import('./index.js').SettingsScript} Script
 * @typedef {import('./index.js').SettingsItem} Item
 * @typedef {import('./index.js').CommonSection} Section
 */
export class SettingsPanel {
  /**
   * @param {Script[]} scripts 등록된 스크립트 (레지스트리의 배열 그대로. 그릴 때마다 본다)
   * @param {() => import('./index.js').Connection[]} connections 정보 보기의 스크립트 (그릴 때마다 묻는다)
   */
  constructor(scripts, connections) {
    this.scripts = scripts;
    this.connections = connections;
    this.isOpen = false;
    /** @type {View} */
    this.view = 'command';
    /** 정보 보기에서 고른 항목 (SELF_ID 또는 스크립트 id) */
    this.infoSelected = SELF_ID;
    /** 새 버전 확인 결과 @type {{ status: 'busy' | 'latest' | 'newer' | 'error', latest?: string, installUrl?: string } | null} */
    this.update = null;
    /** 명령어 보기의 드롭다운에서 고른 스크립트 @type {Script | undefined} */
    this.script = scripts[0];
    /** 스크립트 드롭다운이 열렸는지 */
    this.menuOpen = false;
    /** 열린 드롭다운에서 강조한 스크립트 (키로 옮긴다) @type {Script | undefined} */
    this.menuActive = undefined;
    /** 스크립트마다 오른쪽에 보이는 항목 id. 스크립트를 바꿨다 돌아오면 보던 항목을 되살린다 @type {Map<string, string>} */
    this.selectedBy = new Map();
    /** 라이브러리 보기에서 고른 항목 (스크립트 id 또는 MISSING_ID) */
    this.libSelected = MISSING_ID;
    /** 그릴 때 읽은 값 (값을 보이는 스크립트의 것) @type {import('./index.js').SettingsState} */
    this.state = emptyState();
    /** @type {Element | null} */
    this.returnFocus = null;
    /** 실행 중인 동작 버튼 (`스크립트/항목/동작`) @type {Set<string>} */
    this.busy = new Set();

    this.host = createHost('settings-panel');
    this.root = this.host.attachShadow({ mode: 'open' });
    this.root.innerHTML = `<style>${THEME_CSS}${css}</style>
      <div class="backdrop" hidden>
        <div class="dialog" role="dialog" aria-modal="true" tabindex="-1" aria-labelledby="aha-settings-title">
          <header class="head">
            <h2 id="aha-settings-title" class="title">설정</h2>
            <div class="views" role="tablist" aria-label="보기"></div>
            <button type="button" class="close" aria-label="닫기">✕</button>
          </header>
          <div class="scripts"></div>
          <div class="body">
            <nav class="nav" role="tablist" aria-orientation="vertical"></nav>
            <section class="detail" role="tabpanel"></section>
          </div>
          <footer class="foot">
            <span class="note" role="status"></span>
            <button type="button" class="reset-all" title="고른 스크립트의 켜기/끄기·세부 설정·공통 설정을 모두 지웁니다">이 스크립트 모두 기본값으로</button>
            <button type="button" class="copy-info" title="버전과 브라우저 정보를 한 번에 복사합니다 (문제를 알릴 때 붙여 넣기)">버전 정보 복사</button>
          </footer>
        </div>
      </div>`;
    this.backdrop = this.root.querySelector('.backdrop');
    this.dialog = this.root.querySelector('.dialog');
    this.viewBar = this.root.querySelector('.views');
    this.scriptBar = this.root.querySelector('.scripts');
    this.nav = this.root.querySelector('.nav');
    this.detail = this.root.querySelector('.detail');
    this.resetAll = this.root.querySelector('.reset-all');
    this.copyInfo = this.root.querySelector('.copy-info');
    this.note = this.root.querySelector('.note');

    this.root.querySelector('.close').addEventListener('click', () => this.close());
    this.resetAll.addEventListener('click', () => this.script && this.after(this.script.resetAll()));
    this.copyInfo.addEventListener('click', () => this.copyVersions());
    // 바깥(어두운 배경)을 누르면 닫는다
    this.backdrop.addEventListener('mousedown', (e) => {
      if (e.target === this.backdrop) this.close();
    });
    this.viewBar.addEventListener('click', (e) => {
      const tab = /** @type {HTMLElement} */ (e.target).closest('[data-view]');
      if (tab) this.setView(/** @type {View} */ (tab.dataset.view));
    });
    this.scriptBar.addEventListener('click', (e) => {
      const target = /** @type {HTMLElement} */ (e.target);
      const option = /** @type {HTMLElement | null} */ (target.closest('[data-script]'));
      const script = option && this.scripts.find((x) => x.id === option.dataset.script);
      if (script) this.selectScript(script);
      else if (target.closest('.picker-button')) this.toggleMenu(!this.menuOpen);
    });
    // 드롭다운 항목을 눌러도 포커스는 드롭다운 버튼에 둔다. 드롭다운 밖을 누르면 닫는다
    this.dialog.addEventListener('mousedown', (e) => {
      const target = /** @type {HTMLElement} */ (e.target);
      if (target.closest('.script-menu')) e.preventDefault();
      else if (this.menuOpen && !target.closest('.picker')) this.toggleMenu(false, false);
    });
    this.nav.addEventListener('click', (e) => {
      const target = /** @type {HTMLElement} */ (e.target);
      const tab = target.closest('[data-id]');
      if (tab) this.select(tab.dataset.id);
      const lib = target.closest('[data-lib]');
      if (lib) this.selectLib(lib.dataset.lib);
      const info = target.closest('[data-info]');
      if (info) this.selectInfo(info.dataset.info);
      if (target.closest('.nav-warn')) {
        this.view = 'library';
        this.selectLib(MISSING_ID);
      }
    });
    this.detail.addEventListener('change', (e) => this.onChange(/** @type {HTMLInputElement | HTMLSelectElement} */ (e.target)));
    this.detail.addEventListener('click', (e) => {
      const target = /** @type {HTMLElement} */ (e.target);
      const reset = /** @type {HTMLElement | null} */ (target.closest('[data-reset]'));
      if (reset) this.resetOne(/** @type {string} */ (reset.dataset.reset));
      const action = /** @type {HTMLButtonElement | null} */ (target.closest('button.action[data-action]'));
      if (action) this.runAction(action);
      // 다른 스크립트 칩: 라이브러리 보기에 있으면 거기로, 아니면 명령어 보기의 그 탭으로
      const link = /** @type {HTMLElement | null} */ (target.closest('[data-script-link]'));
      const other = link && this.scripts.find((x) => x.id === link.dataset.scriptLink);
      if (other) this.goTo(other, this.view === 'library' && !!libsOf(other));
      // 명령어 보기로: 라이브러리 보기에 보인 명령어 스크립트의 설정
      const command = /** @type {HTMLElement | null} */ (target.closest('[data-command-link]'));
      const own = command && this.scripts.find((x) => x.id === command.dataset.commandLink);
      if (own) this.goTo(own, false);
      // 설치하기·업데이트하기: 스크립트·엔진이 알린 주소 (http·https만 받는다)
      const install = /** @type {HTMLElement | null} */ (target.closest('[data-install]'));
      if (install?.dataset.install) window.open(install.dataset.install, '_blank', 'noopener');
      // 정보 보기: 바로 가기 링크, 새 버전 확인, 그 스크립트의 설정으로
      const link2 = /** @type {HTMLElement | null} */ (target.closest('[data-open]'));
      if (link2?.dataset.open && /^https?:\/\//.test(link2.dataset.open)) window.open(link2.dataset.open, '_blank', 'noopener');
      if (target.closest('[data-update-check]')) this.checkUpdate();
      const go = /** @type {HTMLElement | null} */ (target.closest('[data-info-open]'));
      const goScript = go && this.scripts.find((x) => x.id === go.dataset.infoOpen);
      if (goScript) this.goTo(goScript, isLibraryScript(goScript));
    });

    // 대화상자 안의 키 입력이 사이트 단축키로 새지 않게 막는다. 체크·버튼·선택 상자의 기본 동작(Space·Enter·Tab·방향키)은 그대로 일어난다
    this.releaseKeys = stopKeyLeaks(this.host, (e) => this.onKeyDown(e));
  }

  /** @param {string} [scriptId] 이 스크립트를 연다 (라이브러리 스크립트면 라이브러리 보기로) */
  open(scriptId) {
    const script = scriptId ? this.scripts.find((s) => s.id === scriptId) : null;
    if (script) this.goTo(script, isLibraryScript(script), false);
    if (!this.host.isConnected) document.body.append(this.host);
    applyHostTheme(this.host);
    if (!this.isOpen) {
      this.isOpen = true;
      this.returnFocus = document.activeElement;
      // 지난번에 연 동안의 동작 버튼 결과는 지운다
      this.note.textContent = '';
    }
    this.render();
    this.backdrop.hidden = false;
    // 마우스로 쓰는 화면이라 열 때 항목에 포커스를 두지 않는다. 대화상자에 두어 Esc·Tab만 받는다
    this.dialog.focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.menuOpen = false;
    this.backdrop.hidden = true;
    const el = this.returnFocus;
    this.returnFocus = null;
    if (el instanceof HTMLElement && el !== document.body && el.isConnected) el.focus({ preventScroll: true });
  }

  /** 등록한 스크립트가 바뀌었을 때 (열려 있으면 리렌더한다) */
  refresh() {
    if (this.isOpen) this.render();
  }

  destroy() {
    this.close();
    this.releaseKeys();
    this.host.remove();
  }

  /** 명령어 보기의 스크립트 드롭다운에 보일 스크립트 */
  get commandScripts() {
    return this.scripts.filter((s) => !isLibraryScript(s));
  }

  /** 라이브러리 보기의 왼쪽 목록: 없는 라이브러리, 라이브러리 스크립트, 라이브러리를 주고받는 명령어 스크립트 */
  get libraryEntries() {
    const withLibs = this.scripts.filter((s) => libsOf(s));
    return {
      missing: this.scripts.flatMap((s) => unmetOf(s).map((r) => ({ ...r, by: s }))),
      libraries: withLibs.filter(isLibraryScript),
      commands: withLibs.filter((s) => !isLibraryScript(s)),
    };
  }

  /** 라이브러리 보기의 ↑↓ 순서 @returns {string[]} */
  get libraryOrder() {
    const e = this.libraryEntries;
    return [...(e.missing.length ? [MISSING_ID] : []), ...e.libraries.map((s) => s.id), ...e.commands.map((s) => s.id)];
  }

  /** 보기 전환에 보일 보기 (보일 것이 없는 보기는 뺀다. 정보는 늘 있다) @returns {View[]} */
  get views() {
    return /** @type {View[]} */ ([
      this.commandScripts.length ? 'command' : '',
      this.scripts.some((s) => libsOf(s)) ? 'library' : '',
      'info',
    ].filter(Boolean));
  }

  /** 정보 보기의 ↑↓ 순서 @returns {string[]} */
  get infoOrder() {
    return [SELF_ID, ...this.connections().map((c) => c.id)];
  }

  /** 값을 보이고 바꾸는 스크립트: 명령어 보기는 고른 탭, 라이브러리 보기는 고른 스크립트 (없는 라이브러리·정보 보기면 없음) */
  get active() {
    if (this.view === 'info') return null;
    if (this.view === 'command') return this.script ?? null;
    return this.scripts.find((s) => s.id === this.libSelected) ?? null;
  }

  /** 명령어 보기에서 오른쪽에 보이는 항목 id (COMMON_ID 또는 명령어 항목 id) */
  get selectedId() {
    if (!this.script) return '';
    const order = listOrder(this.script);
    const id = this.selectedBy.get(this.script.id);
    return id && order.includes(id) ? id : (order[0] ?? '');
  }

  /**
   * 그 스크립트로 옮겨 간다
   * @param {Script} script @param {boolean} library 라이브러리 보기로 @param {boolean} [draw]
   */
  goTo(script, library, draw = true) {
    if (library) {
      this.view = 'library';
      this.libSelected = script.id;
    } else {
      this.view = 'command';
      this.script = script;
    }
    if (draw) {
      this.render();
      this.focusSelected();
    }
  }

  /** @param {View} view */
  setView(view) {
    this.view = view;
    this.render();
    /** @type {HTMLElement | null} */ (this.viewBar.querySelector(`[data-view="${this.view}"]`))?.focus({ preventScroll: true });
  }

  /** 명령어 보기에서 항목을 고른다 @param {string} id */
  select(id) {
    if (!this.script) return;
    this.selectedBy.set(this.script.id, id);
    this.render();
    this.focusSelected();
  }

  /** 라이브러리 보기에서 항목을 고른다 @param {string} id */
  selectLib(id) {
    this.libSelected = id;
    this.render();
    this.focusSelected();
  }

  /** 정보 보기에서 항목을 고른다 @param {string} id */
  selectInfo(id) {
    this.infoSelected = id;
    this.render();
    this.focusSelected();
  }

  /** 새 버전 확인 (엔진 설정 about.checkUpdate). 확인하는 동안 다시 눌러도 무시한다 */
  async checkUpdate() {
    const check = getConfig().about.checkUpdate;
    if (!check || this.update?.status === 'busy') return;
    this.update = { status: 'busy' };
    this.render();
    try {
      const r = await check();
      this.update = { status: r.newer ? 'newer' : 'latest', latest: r.latest, installUrl: r.installUrl };
    } catch (e) {
      error('새 버전 확인 오류', e);
      this.update = { status: 'error' };
    }
    this.refresh();
  }

  /** 버전 정보를 한 번에 복사한다 (문제를 알릴 때 붙여 넣기) */
  async copyVersions() {
    const about = getConfig().about;
    const lines = [
      `${about.name} ${about.version} (${about.debug ? '디버그' : '배포'} 빌드) · 메시지 프로토콜 버전 ${PROTOCOL}`,
      ...this.connections().map((c) => `${c.name} ${c.version}${c.compatible ? '' : ` (호환되지 않음 · 메시지 프로토콜 버전 ${c.protocol})`}`),
      navigator.userAgent,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      this.note.textContent = '버전 정보를 복사했습니다';
    } catch (e) {
      error('버전 정보 복사 오류', e);
      this.note.textContent = '복사하지 못했습니다';
    }
  }

  /** 드롭다운에서 스크립트를 고른다. 그 스크립트에서 보던 항목이 다시 보인다 @param {Script} script */
  selectScript(script) {
    this.script = script;
    this.menuOpen = false;
    this.render();
    this.focusPicker();
  }

  /**
   * 스크립트 드롭다운을 열거나 닫는다. 열면 지금 스크립트를 강조한다
   * @param {boolean} open @param {boolean} [focus] 드롭다운 버튼에 포커스 (바깥을 눌러 닫을 때는 누른 곳에 둔다)
   */
  toggleMenu(open, focus = true) {
    this.menuOpen = open;
    this.menuActive = this.script;
    this.render();
    if (focus) this.focusPicker();
  }

  focusPicker() {
    /** @type {HTMLElement | null} */ (this.scriptBar.querySelector('.picker-button'))?.focus({ preventScroll: true });
  }

  /**
   * 열린 드롭다운의 키. 처리했으면 true
   * @param {KeyboardEvent} e
   */
  onMenuKey(e) {
    const commands = this.commandScripts;
    if (!this.menuOpen) {
      if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) return false;
      e.preventDefault();
      this.toggleMenu(true);
      return true;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (this.menuActive) this.selectScript(this.menuActive);
      return true;
    }
    const byNumber = /^[1-9]$/.test(e.key) ? commands[Number(e.key) - 1] : undefined;
    if (byNumber) {
      e.preventDefault();
      this.selectScript(byNumber);
      return true;
    }
    const key = e.key === 'Tab' ? (e.shiftKey ? 'ArrowUp' : 'ArrowDown') : e.key;
    const next = cycle(commands, this.menuActive, key, 'ArrowDown', 'ArrowUp');
    if (!next) return false;
    e.preventDefault();
    this.menuActive = next;
    this.render();
    return true;
  }

  /** 열린 드롭다운을 버튼 바로 아래(공간이 없으면 위)에, 화면 가장자리를 넘지 않게 둔다 */
  placeMenu() {
    const button = this.scriptBar.querySelector('.picker-button');
    const menu = /** @type {HTMLElement | null} */ (this.scriptBar.querySelector('.script-menu'));
    if (!button || !menu || menu.hidden) return;
    const r = button.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, window.innerWidth - menu.offsetWidth - 8));
    const below = window.innerHeight - r.bottom - 4 >= menu.offsetHeight + 8;
    menu.style.left = `${left}px`;
    menu.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - menu.offsetHeight - 4)}px`;
  }

  /** 왼쪽 목록에서 고른 줄에 포커스 */
  focusSelected() {
    /** @type {HTMLElement | null} */ (this.nav.querySelector('[aria-selected="true"]'))?.focus({ preventScroll: true });
  }

  /**
   * 스크립트에 값을 바꿔 달라고 한 뒤 리렌더한다. 스크립트가 Promise를 돌려주면 끝난 뒤에
   * @param {void | Promise<unknown>} result
   */
  after(result) {
    if (result && typeof result.then === 'function') {
      result.then(() => this.refresh()).catch((e) => error(`설정 바꾸기 오류: ${this.active?.id}`, e));
    } else {
      this.render();
    }
  }

  /** 명령어 하나(또는 `공통 설정`의 섹션 모두)를 기본값으로 @param {string} id */
  resetOne(id) {
    const script = this.active;
    if (!script) return;
    this.after(id === COMMON_ID ? script.resetCommon() : script.reset(id));
  }

  /**
   * 동작 버튼(명령어·공통 설정 섹션의 actions)을 누르면 실행하고 결과를 아래 안내에 보인다. 실행 중에는 버튼을 막는다
   * @param {HTMLButtonElement} button
   */
  async runAction(button) {
    const script = this.active;
    const owner = /** @type {string} */ (button.dataset.owner);
    const common = button.dataset.scope === 'common';
    const holder = script && (common ? (script.common ?? []) : script.items).find((x) => x.id === owner);
    const action = holder?.actions?.find((a) => a.key === button.dataset.action);
    const busyKey = action && `${script.id}/${button.dataset.scope ?? ''}/${owner}/${action.key}`;
    if (!action || this.busy.has(busyKey)) return;
    this.busy.add(busyKey);
    button.disabled = true;
    this.note.textContent = action.busyText ?? `${action.label}…`;
    try {
      const message = await (common ? script.runCommonAction(owner, action.key) : script.runAction(owner, action.key));
      this.note.textContent = message || `${action.label}: 끝났습니다`;
    } catch (e) {
      error(`설정 동작 오류: ${busyKey}`, e);
      this.note.textContent = `${action.label}: 실패했습니다 (${(e && e.message) || e})`;
    } finally {
      this.busy.delete(busyKey);
      // 그사이 리렌더했으면 새 버튼을 푼다
      const current = /** @type {HTMLButtonElement | null} */ (
        this.root.querySelector(`button.action[data-scope="${button.dataset.scope}"][data-owner="${owner}"][data-action="${action.key}"]`)
      );
      if (current) current.disabled = false;
      // 동작이 값을 바꿨을 수 있다
      this.refresh();
    }
  }

  /** @param {KeyboardEvent} e */
  onKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      // 가장 안쪽에 열린 것부터 닫는다
      if (this.menuOpen) this.toggleMenu(false);
      else this.close();
      return;
    }
    const target = /** @type {Element} */ (e.composedPath()[0]);
    if (target instanceof Element && target.closest('.picker-button') && this.onMenuKey(e)) return;
    if (e.key === 'Tab') {
      this.trapFocus(e);
      return;
    }
    if (!(target instanceof Element)) return;
    // 보기 전환은 ←→·Home·End, 왼쪽 목록은 ↑↓·Home·End로 옮긴다. 끝에서 반대쪽 끝으로 돈다
    if (this.viewBar.contains(target)) {
      const next = cycle(this.views, this.view, e.key, 'ArrowRight', 'ArrowLeft');
      if (!next) return;
      e.preventDefault();
      this.setView(next);
    } else if (this.nav.contains(target) && !target.closest('.nav-warn')) {
      // 구분선·그룹 제목은 건너뛴다 (순서에는 항목만 있다)
      if (this.view === 'command') {
        if (!this.script) return;
        const next = cycle(listOrder(this.script), this.selectedId, e.key, 'ArrowDown', 'ArrowUp');
        if (!next) return;
        e.preventDefault();
        this.select(next);
      } else if (this.view === 'info') {
        const next = cycle(this.infoOrder, this.infoSelected, e.key, 'ArrowDown', 'ArrowUp');
        if (!next) return;
        e.preventDefault();
        this.selectInfo(next);
      } else {
        const next = cycle(this.libraryOrder, this.libSelected, e.key, 'ArrowDown', 'ArrowUp');
        if (!next) return;
        e.preventDefault();
        this.selectLib(next);
      }
    }
  }

  /** 오른쪽의 값을 바꿨을 때 @param {HTMLInputElement | HTMLSelectElement} el */
  onChange(el) {
    const script = this.active;
    if (!script) return;
    if (el.dataset.role === 'enabled') this.after(script.setEnabled(this.selectedId, /** @type {HTMLInputElement} */ (el).checked));
    else if (el.dataset.option && el.dataset.owner) {
      const value = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value;
      if (el.dataset.scope === 'common') this.after(script.setCommonOption(el.dataset.owner, el.dataset.option, value));
      else this.after(script.setOption(el.dataset.owner, el.dataset.option, value));
    }
  }

  /** 지금 저장된 값으로 리렌더한다. 포커스는 같은 자리에 둔다 */
  render() {
    const commands = this.commandScripts;
    const views = this.views;
    // 보일 것이 없는 보기에 머물지 않는다 (명령어 → 라이브러리 → 정보 순으로)
    if (!views.includes(this.view)) this.view = views[0];
    // 고른 스크립트가 빠졌으면(다시 실행 등) 첫 스크립트로
    if (!this.script || !commands.includes(this.script)) this.script = commands[0];
    if (this.view !== 'command' || !this.script) this.menuOpen = false;
    if (!this.menuActive || !commands.includes(this.menuActive)) this.menuActive = this.script;
    if (this.view === 'library' && !this.libraryOrder.includes(this.libSelected)) this.libSelected = this.libraryOrder[0];
    if (this.view === 'info' && !this.infoOrder.includes(this.infoSelected)) this.infoSelected = SELF_ID;

    const active = this.active;
    this.state = active ? { ...emptyState(), ...active.read() } : emptyState();
    const focused = /** @type {HTMLElement | null} */ (this.root.activeElement);
    const focusKey = focused?.dataset?.focusKey;

    this.viewBar.replaceChildren(...views.map((v) => this.renderViewTab(v, VIEW_LABELS[v])));

    if (this.view === 'command') {
      this.scriptBar.replaceChildren(...this.renderScriptPicker(commands));
      this.renderCommandView();
    } else if (this.view === 'info') {
      // 정보 보기는 왼쪽 목록이 곧 스크립트 목록이라 위 줄을 쓰지 않는다
      this.scriptBar.replaceChildren();
      this.renderInfoView();
    } else {
      this.scriptBar.replaceChildren(el('span', 'bar-note', '스크립트끼리 주고받는 기능입니다. 아카커맨드가 이어 줍니다.'));
      this.renderLibraryView();
    }
    const script = this.script;
    this.scriptBar.hidden = this.view === 'info';
    this.resetAll.hidden = this.view !== 'command';
    this.copyInfo.hidden = this.view !== 'info';
    this.resetAll.disabled = !script || !(script.items.some((f) => this.state.custom[f.id]) || (script.common ?? []).some((s) => this.state.common.custom[s.id]));

    if (focusKey) /** @type {HTMLElement | null} */ (this.root.querySelector(`[data-focus-key="${focusKey}"]`))?.focus({ preventScroll: true });
    this.placeMenu();
  }

  renderCommandView() {
    const script = /** @type {Script} */ (this.script);
    const id = this.selectedId;
    this.nav.setAttribute('aria-label', `${script.name} 설정`);
    const rows = [];
    if (script.common?.length) {
      rows.push(this.renderTab({ id: COMMON_ID, attr: 'id', name: '공통 설정', state: el('span', 'state'), current: id === COMMON_ID }));
      if (script.items.length) rows.push(divider());
    }
    for (const f of script.items) {
      const on = !!this.state.enabled[f.id];
      rows.push(this.renderTab({ id: f.id, attr: 'id', name: shortName(f.name), state: el('span', on ? 'state on' : 'state', on ? '켜짐' : '꺼짐'), current: id === f.id }));
    }
    const unmet = unmetOf(script).length;
    if (unmet) {
      const warn = el('button', 'nav-warn', `⚠ 필요한 라이브러리 ${unmet}개 · 보기`);
      warn.type = 'button';
      warn.dataset.focusKey = 'nav-warn';
      rows.push(warn);
    }
    this.nav.replaceChildren(...rows);

    const item = script.items.find((f) => f.id === id);
    const detail = id === COMMON_ID ? this.renderCommon(script) : item ? this.renderItem(item) : [el('p', 'hint', '설정할 것이 없습니다')];
    this.detail.replaceChildren(...detail);
    this.detail.setAttribute('aria-label', id === COMMON_ID ? '공통 설정' : (item?.name ?? ''));
  }

  renderLibraryView() {
    const { missing, libraries, commands } = this.libraryEntries;
    this.nav.setAttribute('aria-label', '라이브러리');
    const rows = [];
    if (missing.length) {
      rows.push(this.renderTab({ id: MISSING_ID, attr: 'lib', name: '없는 라이브러리', state: el('span', 'state warn', `⚠ ${missing.length}`), current: this.libSelected === MISSING_ID }));
      if (libraries.length || commands.length) rows.push(divider());
    }
    for (const s of libraries) rows.push(this.renderLibTab(s));
    if (commands.length) {
      if (libraries.length) rows.push(divider());
      const label = el('div', 'group-label', '명령어 스크립트');
      label.setAttribute('role', 'presentation');
      rows.push(label, ...commands.map((s) => this.renderLibTab(s)));
    }
    this.nav.replaceChildren(...rows);

    const script = this.active;
    this.detail.replaceChildren(...(script ? this.renderLibScript(script) : this.renderMissing(missing)));
    this.detail.setAttribute('aria-label', script ? script.name : '없는 라이브러리');
  }

  renderInfoView() {
    const about = getConfig().about;
    const list = this.connections();
    this.nav.setAttribute('aria-label', '정보');
    const rows = [this.renderTab({ id: SELF_ID, attr: 'info', name: about.name, state: el('span', 'state', `v${about.version}`), current: this.infoSelected === SELF_ID })];
    if (list.length) {
      const label = el('div', 'group-label', '로드된 스크립트');
      label.setAttribute('role', 'presentation');
      rows.push(divider(), label);
      for (const c of list) {
        const state = c.compatible ? el('span', 'state', `v${c.version}`) : el('span', 'state warn', '⚠ 호환성');
        rows.push(this.renderTab({ id: c.id, attr: 'info', name: c.name, state, current: this.infoSelected === c.id }));
      }
    }
    this.nav.replaceChildren(...rows);

    const conn = list.find((c) => c.id === this.infoSelected);
    this.detail.replaceChildren(...(conn ? this.renderConnection(conn) : this.renderAbout()));
    this.detail.setAttribute('aria-label', conn ? conn.name : about.name);
  }

  /** 정보 보기의 엔진 자신: 버전·메시지 프로토콜 버전·새 버전 확인·바로 가기 @returns {HTMLElement[]} */
  renderAbout() {
    const about = getConfig().about;
    const head = el('div', 'detail-head');
    head.append(el('h3', 'detail-title', about.name), el('span', 'kind', `v${about.version}`), el('span', 'kind', about.debug ? '디버그 빌드' : '배포 빌드'));
    const box = el('div', 'options');
    box.append(
      infoRow(about.name, '', el('span', 'info-value', about.version)),
      infoRow('메시지 프로토콜 버전', '사용하는 프로토콜 버전이 다를 경우 스크립트가 불러와지지 않습니다.', el('span', 'info-value', String(PROTOCOL))),
    );
    if (about.checkUpdate) box.append(infoRow('새 버전', '', ...this.renderUpdate()));
    const out = [head, el('p', 'desc', '명령어 엔진입니다. 다른 스크립트의 명령어·설정·라이브러리를 이어 줍니다.'), el('h4', 'section', '버전'), box];
    if (about.links?.length) {
      const links = el('p', 'info-links', '바로 가기');
      for (const l of about.links) {
        const chip = el('button', 'script-chip', l.label);
        chip.type = 'button';
        chip.dataset.open = l.url;
        chip.dataset.focusKey = `open:${l.url}`;
        chip.title = l.url;
        links.append(chip);
      }
      out.push(links);
    }
    return out;
  }

  /** 새 버전 줄의 오른쪽: 결과와 버튼 (새 버전이 있으면 업데이트하기) @returns {HTMLElement[]} */
  renderUpdate() {
    const u = this.update;
    const out = [];
    if (u?.status === 'latest') out.push(el('span', 'info-state ok', `✓ 최신 버전 (v${u.latest})`));
    if (u?.status === 'newer') out.push(el('span', 'info-state new', `새 버전 v${u.latest}`));
    if (u?.status === 'error') out.push(el('span', 'info-state bad', '확인하지 못했습니다'));
    if (u?.status === 'newer' && u.installUrl) {
      const button = el('button', 'action', '업데이트하기');
      button.type = 'button';
      button.dataset.install = u.installUrl;
      button.dataset.focusKey = 'update-install';
      out.push(button);
    } else {
      // 확인하는 동안에도 막지 않고(포커스를 잃지 않게) 누르면 무시한다
      const button = el('button', 'action', u?.status === 'busy' ? '확인하는 중…' : '확인');
      button.type = 'button';
      button.dataset.updateCheck = '';
      button.dataset.focusKey = 'update-check';
      out.push(button);
    }
    return out;
  }

  /** 정보 보기의 스크립트 하나: 버전·메시지 프로토콜 버전·호환성 @param {import('./index.js').Connection} c @returns {HTMLElement[]} */
  renderConnection(c) {
    const engine = getConfig().about.name;
    const head = el('div', 'detail-head');
    head.append(el('h3', 'detail-title', c.name), el('span', 'kind', `v${c.version}`));
    const out = [head];
    const box = el('div', 'options');
    box.append(infoRow('스크립트 버전', '', el('span', 'info-value', c.version)));
    if (c.compatible) {
      out.push(el('p', 'desc', `${engine}${josa(engine, '와', '과')} 이어져 있습니다.`));
      box.append(
        infoRow('메시지 프로토콜 버전', '', el('span', 'info-state ok', '✓ 호환'), el('span', 'info-value', String(c.protocol))),
        infoRow('명령어', '', el('span', 'info-value', `${c.commands}개`)),
      );
    } else {
      const update = c.protocol < PROTOCOL ? c.name : engine;
      out.push(
        el('p', 'desc', '호환되지 않아 이어지지 않았습니다. 이 스크립트의 명령어와 설정은 쓸 수 없습니다.'),
        el('p', 'info-warn', `⚠ ${update}${josa(update, '를', '을')} 업데이트해야 합니다.`),
      );
      box.append(infoRow('메시지 프로토콜 버전', `${engine}${josa(engine, '는', '은')} ${PROTOCOL}`, el('span', 'info-value bad', `${c.protocol} ⚠`)));
    }
    out.push(el('h4', 'section', '버전'), box);
    const script = c.compatible && this.scripts.find((s) => s.id === c.id);
    if (script) {
      const button = el('button', 'action', isLibraryScript(script) ? '라이브러리 보기' : '명령어 설정 보기');
      button.type = 'button';
      button.dataset.infoOpen = script.id;
      button.dataset.focusKey = `info-open:${script.id}`;
      const p = el('p', 'info-links');
      p.append(button);
      out.push(p);
    }
    return out;
  }

  /** 라이브러리 보기 왼쪽 목록의 스크립트 한 줄 @param {Script} s */
  renderLibTab(s) {
    const unmet = unmetOf(s).length;
    const state = unmet ? el('span', 'state warn', `⚠ ${unmet}`) : el('span', 'state', `v${s.version}`);
    return this.renderTab({ id: s.id, attr: 'lib', name: s.name, state, current: this.libSelected === s.id });
  }

  /** @param {View} view @param {string} label */
  renderViewTab(view, label) {
    const tab = el('button', 'view', label);
    tab.type = 'button';
    tab.dataset.view = view;
    tab.dataset.focusKey = `view:${view}`;
    tab.setAttribute('role', 'tab');
    const current = view === this.view;
    tab.setAttribute('aria-selected', String(current));
    tab.tabIndex = current ? 0 : -1;
    if (view === 'library') {
      const n = this.libraryEntries.missing.length;
      if (n) {
        const warn = el('span', 'view-warn', `⚠ ${n}`);
        warn.title = `필요한 라이브러리 ${n}개를 쓸 수 없습니다`;
        tab.append(warn);
      }
    }
    if (view === 'info') {
      const n = this.connections().filter((c) => !c.compatible).length;
      if (n) {
        const warn = el('span', 'view-warn', `⚠ ${n}`);
        warn.title = `호환되지 않는 스크립트 ${n}개`;
        tab.append(warn);
      }
    }
    return tab;
  }

  /**
   * 스크립트 고르기 줄: `스크립트` 글자, 드롭다운(버튼과 목록), 고른 스크립트의 명령어 수
   * @param {Script[]} commands 명령어 보기에 보일 스크립트
   */
  renderScriptPicker(commands) {
    const script = /** @type {Script} */ (this.script);
    const label = el('span', 'script-label', '스크립트');
    label.id = 'aha-script-label';

    const button = el('button', 'picker-button');
    button.type = 'button';
    button.dataset.focusKey = 'script-picker';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', String(this.menuOpen));
    button.setAttribute('aria-controls', 'aha-script-menu');
    button.setAttribute('aria-labelledby', 'aha-script-label aha-script-current');
    const name = el('span', 'picker-name', script.name);
    name.id = 'aha-script-current';
    button.append(name, el('span', 'script-version', `v${script.version}`));
    const unmet = unmetOf(script).length;
    if (unmet) button.append(scriptWarn(unmet));
    const caret = el('span', 'caret');
    caret.setAttribute('aria-hidden', 'true');
    button.append(caret);

    // 목록은 닫혀 있어도 그려 둔다(hidden). 번호·✓는 CSS가 그린다
    const menu = el('ul', 'script-menu');
    menu.id = 'aha-script-menu';
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', '스크립트');
    menu.hidden = !this.menuOpen;
    commands.forEach((s, i) => {
      const option = el('li', 'script-option');
      option.id = `aha-script-${i}`;
      option.dataset.script = s.id;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(s === script));
      if (s === this.menuActive) {
        option.classList.add('active');
        if (this.menuOpen) button.setAttribute('aria-activedescendant', option.id);
      }
      if (i >= 9) option.classList.add('no-number');
      option.append(el('span', 'picker-name', s.name), el('span', 'script-version', `v${s.version}`));
      const n = unmetOf(s).length;
      if (n) option.append(scriptWarn(n));
      menu.append(option);
    });

    const picker = el('div', 'picker');
    picker.append(button, menu);
    const count = el('span', 'script-count', `명령어 ${script.items.length}개${script.common?.length ? ' · 공통 설정' : ''}`);
    return [label, picker, count];
  }

  /**
   * 왼쪽 목록의 한 줄
   * @param {{ id: string, attr: 'id' | 'lib' | 'info', name: string, state: HTMLElement, current: boolean }} o
   */
  renderTab({ id, attr, name, state, current }) {
    const tab = el('button', 'tab');
    tab.type = 'button';
    tab.dataset[attr] = id;
    tab.dataset.focusKey = `${attr}:${id}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(current));
    // 목록 안에서는 ↑↓로 옮기므로 Tab으로는 고른 줄에만 들어간다
    tab.tabIndex = current ? 0 : -1;
    tab.append(el('span', 'tab-name', name), state);
    return tab;
  }

  /** `공통 설정` 상세 @param {Script} script @returns {HTMLElement[]} */
  renderCommon(script) {
    const head = el('div', 'detail-head');
    head.append(el('h3', 'detail-title', '공통 설정'));
    return [
      head,
      el('p', 'desc', '이 스크립트의 모든 명령어에 함께 적용됩니다.'),
      ...this.renderSections(script),
      this.renderReset(COMMON_ID, '공통 설정 기본값으로', (script.common ?? []).some((s) => this.state.common.custom[s.id])),
    ];
  }

  /** 공통 설정의 섹션들: 제목·설명과, 세부 설정·동작을 한 상자에 @param {Script} script @returns {HTMLElement[]} */
  renderSections(script) {
    const out = [];
    for (const s of script.common ?? []) {
      if (s.title) out.push(el('h4', 'section', s.title));
      if (s.description) out.push(el('p', s.title ? 'section-desc' : 'desc', s.description));
      const values = this.state.common.options[s.id] ?? {};
      const box = el('div', 'options');
      for (const opt of s.options ?? []) box.append(this.renderOption(s.id, opt, values[opt.key], true, 'common'));
      for (const a of s.actions ?? []) box.append(this.renderAction(s.id, a, 'common'));
      if (box.childElementCount) out.push(box);
    }
    return out;
  }

  /** 명령어 상세 @param {Item} f @returns {HTMLElement[]} */
  renderItem(f) {
    const on = !!this.state.enabled[f.id];
    const out = [];

    const head = el('div', 'detail-head');
    head.append(el('h3', 'detail-title', f.name));
    if (f.command && f.command !== f.name) head.append(el('code', 'kind', f.command));
    head.append(this.renderSwitch({ checked: on, label: '사용', role: 'enabled', focusKey: 'enabled' }));
    out.push(head);

    if (f.description) out.push(el('p', 'desc', f.description));
    out.push(renderPlaces(f.places ?? [], this.script?.placeLabels));

    if (f.actions?.length) {
      const list = el('div', 'options');
      for (const a of f.actions) list.append(this.renderAction(f.id, a));
      out.push(el('h4', 'section', '동작'), list);
    }

    const options = f.options ?? [];
    if (options.length) {
      const values = this.state.options[f.id] ?? {};
      const list = el('div', on ? 'options' : 'options off');
      for (const opt of options) list.append(this.renderOption(f.id, opt, values[opt.key], on));
      out.push(el('h4', 'section', '세부 설정'), list);
      if (!on) out.push(el('p', 'hint', '명령어를 켜면 세부 설정이 적용됩니다'));
    } else {
      out.push(el('p', 'hint', '세부 설정이 없는 명령어입니다'));
    }

    out.push(this.renderReset(f.id, '이 명령어만 기본값으로', !!this.state.custom[f.id]));
    return out;
  }

  /**
   * 라이브러리 보기의 스크립트 상세: 제공하는 것·필요한 것, 라이브러리 스크립트면 설정(공통 설정)
   * @param {Script} script @returns {HTMLElement[]}
   */
  renderLibScript(script) {
    const info = libsOf(script) ?? { provides: [], requires: [] };
    const library = isLibraryScript(script);
    const out = [];
    const head = el('div', 'detail-head');
    head.append(el('h3', 'detail-title', script.name), el('span', 'script-version', `v${script.version}`), el('span', 'kind', library ? '라이브러리 스크립트' : '명령어 스크립트'));
    out.push(head);
    if (!library) {
      const p = el('p', 'desc', '명령어 설정은 ');
      const link = el('button', 'script-chip', `명령어 › ${script.name}`);
      link.type = 'button';
      link.dataset.commandLink = script.id;
      link.dataset.focusKey = `command-link:${script.id}`;
      p.append(link, '에 있습니다.');
      out.push(p);
    }
    if (info.provides.length || library) {
      out.push(el('h4', 'section', '제공하는 것'));
      out.push(info.provides.length ? this.renderProvides(info.provides) : el('p', 'hint', '지금 제공하는 라이브러리가 없습니다'));
    }
    if (info.requires.length) out.push(el('h4', 'section', '필요한 것'), this.renderRequires(info.requires));
    if (library && script.common?.length) {
      out.push(el('h4', 'section', '설정'), ...this.renderSections(script));
      out.push(this.renderReset(COMMON_ID, '설정 기본값으로', script.common.some((s) => this.state.common.custom[s.id])));
    }
    return out;
  }

  /** `없는 라이브러리` 상세: 모든 스크립트의 쓸 수 없는 필요한 것 @param {(import('./index.js').LibraryRequirement & { by: Script })[]} missing */
  renderMissing(missing) {
    const head = el('div', 'detail-head');
    head.append(el('h3', 'detail-title', '없는 라이브러리'), el('span', 'kind', `${missing.length}개`));
    return [head, el('p', 'desc', '설치하거나 업데이트해야 그 스크립트의 기능이 모두 동작합니다.'), this.renderRequires(missing, true)];
  }

  /** 제공하는 서비스 목록 @param {import('./index.js').LibraryInfo['provides']} provides */
  renderProvides(provides) {
    const list = el('div', 'libs');
    for (const p of provides) {
      const row = el('div', 'lib');
      row.append(el('code', 'lib-name', p.name), el('span', 'lib-state ok', `v${p.version}`));
      const meta = el('div', 'lib-meta');
      if (p.description) meta.append(p.description);
      meta.append(el('span', 'lib-users', p.users.length ? '쓰는 스크립트' : '쓰는 스크립트 없음'));
      for (const u of p.users) meta.append(this.renderScriptChip(u));
      row.append(meta);
      list.append(row);
    }
    return list;
  }

  /**
   * 필요한 서비스 목록 (상태·설치하기)
   * @param {(import('./index.js').LibraryRequirement & { by?: Script })[]} requires @param {boolean} [withOwner] 필요한 스크립트도 보인다
   */
  renderRequires(requires, withOwner = false) {
    const list = el('div', 'libs');
    for (const r of requires) {
      const row = el('div', 'lib');
      row.append(el('code', 'lib-name', r.service), el('span', r.status === 'ready' ? 'lib-state ok' : 'lib-state bad', statusText(r)));
      const meta = el('div', 'lib-meta');
      const words = [r.name !== r.service ? r.name : '', r.version ? `v${r.version} 이상` : '', r.optional ? '없어도 됨' : ''].filter(Boolean);
      meta.append(words.join(' · '));
      if (r.provider) meta.append(el('span', 'lib-users', '제공'), this.renderScriptChip(r.provider));
      if (withOwner && r.by) meta.append(el('span', 'lib-users', '필요한 곳'), this.renderScriptChip(r.by));
      if (r.status !== 'ready' && r.installUrl) {
        const button = el('button', 'action', r.status === 'version' ? '업데이트하기' : '설치하기');
        button.type = 'button';
        button.dataset.install = r.installUrl;
        button.dataset.focusKey = `install:${r.by?.id ?? ''}:${r.service}`;
        meta.append(button);
      }
      row.append(meta);
      list.append(row);
    }
    return list;
  }

  /** 다른 스크립트 칩. 설정 화면에 있는 스크립트면 누를 수 있다 @param {{ id: string, name: string }} who */
  renderScriptChip(who) {
    const known = this.scripts.some((x) => x.id === who.id && x !== this.active);
    if (!known) return el('span', 'script-chip static', who.name);
    const chip = el('button', 'script-chip', who.name);
    chip.type = 'button';
    chip.dataset.scriptLink = who.id;
    chip.dataset.focusKey = `script-link:${who.id}`;
    chip.title = `${who.name}(으)로 옮겨 가기`;
    return chip;
  }

  /**
   * 동작 한 줄
   * @param {string} owner 명령어 항목·섹션 id @param {import('./index.js').SettingAction} a @param {'item' | 'common'} [scope] 공통 설정이면 'common'
   */
  renderAction(owner, a, scope = 'item') {
    const row = el('div', 'action-row');
    const button = el('button', 'action', a.label);
    button.type = 'button';
    button.dataset.owner = owner;
    button.dataset.scope = scope;
    button.dataset.action = a.key;
    button.dataset.focusKey = `action:${scope}:${owner}:${a.key}`;
    button.disabled = this.busy.has(`${this.active?.id}/${scope}/${owner}/${a.key}`);
    row.append(button);
    if (a.description) row.append(el('span', 'option-desc', a.description));
    return row;
  }

  /** 기본값으로 버튼 @param {string} id 항목 id 또는 COMMON_ID @param {string} label @param {boolean} enabled */
  renderReset(id, label, enabled) {
    const reset = el('button', 'reset-one', label);
    reset.type = 'button';
    reset.dataset.reset = id;
    reset.dataset.focusKey = `reset:${id}`;
    reset.disabled = !enabled;
    return reset;
  }

  /**
   * 세부 설정 한 줄
   * @param {string} owner 명령어 항목·섹션 id @param {import('./index.js').SettingOption} opt @param {any} value @param {boolean} enabled
   * @param {'item' | 'common'} [scope] 공통 설정이면 'common'
   */
  renderOption(owner, opt, value, enabled, scope = 'item') {
    const row = el('div', 'option');
    const text = el('div', 'option-text');
    const id = `aha-opt-${scope}-${owner}-${opt.key}`;
    const label = el('label', 'option-label', opt.label);
    label.htmlFor = id;
    text.append(label);
    if (opt.description) text.append(el('span', 'option-desc', opt.description));
    row.append(text);

    const focusKey = `opt:${scope}:${owner}:${opt.key}`;
    if (opt.type === 'toggle') {
      row.append(this.renderSwitch({ checked: value, id, owner, scope, option: opt.key, focusKey, disabled: !enabled }));
    } else {
      const select = el('select', 'select');
      select.id = id;
      select.dataset.owner = owner;
      select.dataset.scope = scope;
      select.dataset.option = opt.key;
      select.dataset.focusKey = focusKey;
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
   * @param {{ checked: boolean, label?: string, id?: string, role?: string, owner?: string, scope?: string, option?: string, focusKey: string, disabled?: boolean }} o
   */
  renderSwitch(o) {
    const wrap = el('label', 'switch');
    const box = el('input', '');
    box.type = 'checkbox';
    box.setAttribute('role', 'switch');
    box.checked = !!o.checked;
    box.disabled = !!o.disabled;
    if (o.id) box.id = o.id;
    if (o.role) box.dataset.role = o.role;
    if (o.owner) box.dataset.owner = o.owner;
    if (o.scope) box.dataset.scope = o.scope;
    if (o.option) box.dataset.option = o.option;
    box.dataset.focusKey = o.focusKey;
    wrap.append(box, el('span', 'track'));
    if (o.label) wrap.append(el('span', 'switch-label', o.label));
    return wrap;
  }

  /** Tab이 대화상자 밖(사이트)으로 나가지 않게 처음·끝에서 반대쪽으로 돌린다 @param {KeyboardEvent} e */
  trapFocus(e) {
    const items = [...this.dialog.querySelectorAll('button, input, select')].filter(
      (x) => !(/** @type {HTMLButtonElement} */ (x).disabled) && /** @type {HTMLElement} */ (x).tabIndex >= 0 && !x.closest('[hidden]'),
    );
    if (!items.length) return;
    const current = items.includes(/** @type {Element} */ (this.root.activeElement)) ? this.root.activeElement : null;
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

/** 값이 없을 때 @returns {import('./index.js').SettingsState} */
const emptyState = () => ({ enabled: {}, options: {}, custom: {}, common: { options: {}, custom: {} } });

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

/** 필요한 라이브러리를 쓸 수 없는 스크립트의 표시 @param {number} unmet */
function scriptWarn(unmet) {
  const warn = el('span', 'script-warn', '⚠');
  warn.title = `필요한 라이브러리 ${unmet}개를 쓸 수 없습니다`;
  return warn;
}

/**
 * 정보 보기의 한 줄: 왼쪽에 이름(과 설명), 오른쪽에 값·버튼
 * @param {string} label @param {string} desc @param {...HTMLElement} right
 */
function infoRow(label, desc, ...right) {
  const row = el('div', 'option');
  const text = el('div', 'option-text');
  text.append(el('span', 'option-label', label));
  if (desc) text.append(el('span', 'option-desc', desc));
  row.append(text, ...right);
  return row;
}

/** 받침에 따라 조사를 고른다: josa('아카커맨드', '와', '과') → '와' @param {string} word @param {string} plain 받침 없을 때 @param {string} final 받침 있을 때 */
function josa(word, plain, final) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0 ? final : plain;
}

/** 왼쪽 목록의 구분선 (누를 수 없다) */
function divider() {
  const line = el('div', 'divider');
  line.setAttribute('role', 'presentation');
  return line;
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
