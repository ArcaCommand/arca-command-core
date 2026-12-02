import { THEME_CSS, NOTICE_CSS, NOTICE_ICONS } from 'arca-command-client/theme';
import { parseVersion } from 'arca-command-client/protocol';
import { stopKeyLeaks } from '../platform/dom.js';
import { createStore } from '../platform/storage.js';
import { createHost, applyHostTheme } from './config.js';

/** 스크립트가 이어진 뒤 이만큼 기다렸다가 띄운다 (라이브러리를 제공하는 스크립트가 늦게 뜰 수 있다) */
const WAIT_MS = 3000;

/**
 * @typedef {object} NoticeEntry  스크립트 하나가 필요로 하는 라이브러리 하나 (bridge.js가 만든다)
 * @property {string} script      필요로 하는 스크립트 id
 * @property {string} scriptName
 * @property {number} since       그 스크립트가 이어진 때
 * @property {string} service
 * @property {string} name        라이브러리의 보일 이름
 * @property {string} [version]   필요한 버전
 * @property {string} [installUrl]
 * @property {'ready' | 'missing' | 'version'} status
 * @property {string} [have]      제공하는 쪽의 버전
 */

/**
 * 필요한 라이브러리가 없거나 버전이 맞지 않을 때 화면 아래에 띄우는 안내 배너.
 * 모든 스크립트의 필요 목록과 제공 상황을 아는 아카커맨드가 카드 하나에 스크립트마다 한 줄로 그린다(모양은 NOTICE_CSS, 클라이언트의 버전 불일치 안내와 같다).
 * (아카커맨드가 없거나 버전이 맞지 않는 것은 arca-command-client의 setupClientNotice가 알린다.)
 *
 * - 줄 안에 라이브러리마다 할 일과 [설치]·[업데이트] (스크립트가 installUrl을 적었고, 라이브러리를 받으면 될 때)
 * - [다시 보지 않기]: 보이는 줄을 다음부터 띄우지 않는다 (아카커맨드의 GM 저장소, 스크립트·서비스마다). 한 번 쓸 수 있게 되면 풀린다
 * - ✕·Esc: 이 페이지에서만 닫는다
 * - 사이트 테마를 따른다 (공개 속성을 단 호스트라 열려 있는 동안의 변경도 따라간다)
 */
export class LibraryNotice {
  /** @param {AbortSignal} signal */
  constructor(signal) {
    this.signal = signal;
    /** @type {NoticeEntry[]} */
    this.entries = [];
    /** 이 페이지에서 닫은 줄 @type {Set<string>} */
    this.closed = new Set();
    this.timer = 0;
    this.store = createStore('library-notice');
    /** @type {HTMLElement | null} */
    this.host = null;
    /** @type {(() => void) | null} */
    this.releaseKeys = null;
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(this.timer);
        this.remove();
      },
      { once: true },
    );
  }

  /** @param {NoticeEntry[]} entries */
  update(entries) {
    if (this.signal.aborted) return;
    this.entries = entries;
    this.render();
  }

  /** @returns {Record<string, boolean>} */
  never() {
    const v = this.store.get('never', {});
    return v && typeof v === 'object' ? v : {};
  }

  render() {
    clearTimeout(this.timer);
    const never = this.never();
    // 한 번 쓸 수 있게 되면 다시 보지 않기를 푼다: 나중에 그 라이브러리를 지우면 다시 알린다
    const met = this.entries.filter((e) => e.status === 'ready' && never[key(e)]);
    if (met.length) {
      for (const e of met) delete never[key(e)];
      this.store.set('never', never);
    }
    const now = Date.now();
    const show = this.entries.filter((e) => e.status !== 'ready' && !never[key(e)] && !this.closed.has(key(e)));
    const due = show.filter((e) => now - e.since >= WAIT_MS);
    const later = show.filter((e) => now - e.since < WAIT_MS);
    if (later.length) this.timer = setTimeout(() => this.render(), Math.min(...later.map((e) => WAIT_MS - (now - e.since))) + 50);
    if (!due.length) {
      this.remove();
      return;
    }
    this.draw(due);
  }

  /** @param {NoticeEntry[]} shown */
  draw(shown) {
    if (!this.host) {
      this.host = createHost('library-notice');
      const root = this.host.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>${THEME_CSS}${NOTICE_CSS}${CSS}</style>
        <section class="box" role="alert">
          <header>
            <span class="icon">${NOTICE_ICONS.terminal}</span>
            <strong class="title">확인이 필요한 스크립트</strong>
            <button type="button" class="close" aria-label="닫기" title="이 페이지에서 닫기">${NOTICE_ICONS.close}</button>
          </header>
          <ul class="lines"></ul>
          <footer>
            <span class="hint">설치·업데이트한 뒤 새로 고치세요</span>
            <button type="button" class="never">다시 보지 않기</button>
          </footer>
        </section>`;
      root.addEventListener('click', (e) => {
        const button = /** @type {HTMLElement} */ (e.target).closest('button');
        if (button) this.press(button);
      });
      this.releaseKeys = stopKeyLeaks(this.host, (e) => {
        const target = e.composedPath()[0];
        if (e.key === 'Escape') {
          e.preventDefault();
          this.dismiss(false);
        } else if ((e.key === 'Enter' || e.key === ' ') && target instanceof HTMLButtonElement) {
          // window에서 키를 끊으면 Firefox는 버튼의 기본 동작을 하지 않는다
          e.preventDefault();
          target.click();
        }
      });
      document.body.append(this.host);
      applyHostTheme(this.host);
    }
    const root = /** @type {ShadowRoot} */ (this.host.shadowRoot);
    const lines = /** @type {HTMLElement} */ (root.querySelector('.lines'));
    // 스크립트마다 한 줄, 그 스크립트의 문제(라이브러리마다)를 줄 안에 쌓는다 (처음 나온 차례)
    /** @type {Map<string, NoticeEntry[]>} */
    const byScript = new Map();
    for (const e of shown) byScript.set(e.script, [...(byScript.get(e.script) ?? []), e]);
    lines.replaceChildren(
      ...[...byScript.values()].map((list) => {
        const li = document.createElement('li');
        const dot = document.createElement('span');
        dot.className = list.some((e) => e.status === 'version') ? 'dot warn' : 'dot';
        const name = document.createElement('span');
        name.className = 'name';
        name.textContent = list[0].scriptName;
        const issues = document.createElement('span');
        issues.className = 'issues';
        issues.append(...list.map(issueOf));
        li.append(dot, name, issues);
        return li;
      }),
    );
  }

  /** @param {HTMLElement} button */
  press(button) {
    if (button.classList.contains('install')) window.open(button.dataset.url, '_blank', 'noopener');
    else if (button.classList.contains('never')) this.dismiss(true);
    else if (button.classList.contains('close')) this.dismiss(false);
  }

  /** 보이는 줄을 닫는다 @param {boolean} forever 다시 보지 않기 */
  dismiss(forever) {
    const keys = [...(this.host?.shadowRoot?.querySelectorAll('[data-key]') ?? [])].map((x) => /** @type {HTMLElement} */ (x).dataset.key ?? '');
    for (const k of keys) this.closed.add(k);
    if (forever) {
      const never = this.never();
      for (const k of keys) never[k] = true;
      this.store.set('never', never);
    }
    this.remove();
  }

  remove() {
    this.releaseKeys?.();
    this.releaseKeys = null;
    this.host?.remove();
    this.host = null;
  }
}

/** @param {NoticeEntry} e */
const key = (e) => `${e.script}|${e.service}`;

/** 스크립트 줄 안의 문제 하나 (라이브러리 하나): 할 일과, 라이브러리를 받으면 되는 경우 그 버튼 @param {NoticeEntry} e */
function issueOf(e) {
  const issue = document.createElement('span');
  issue.className = 'issue';
  issue.dataset.key = key(e);
  const text = document.createElement('span');
  // 제공하는 쪽의 major가 더 높으면 필요로 하는 스크립트가 옛 판이다 (라이브러리 주소로는 고칠 수 없다)
  const have = parseVersion(e.have);
  const want = parseVersion(e.version);
  const scriptOld = e.status === 'version' && !!have && !!want && have[0] > want[0];
  if (e.status === 'missing') text.textContent = `${e.name} 없음`;
  else if (scriptOld) text.textContent = `${e.name} v${e.have}와(과) 맞지 않음 · ${e.scriptName} 업데이트`;
  else text.textContent = `${e.name} v${e.version} 이상 필요 (지금 v${e.have})`;
  issue.append(text);
  if (e.installUrl && !scriptOld) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'install small';
    b.dataset.url = e.installUrl;
    b.textContent = e.status === 'version' ? '업데이트' : '설치';
    issue.append(b);
  }
  return issue;
}

/* 색 변수·all: initial·color-scheme은 THEME_CSS, 카드 모양은 NOTICE_CSS(클라이언트의 버전 불일치 안내와 같다)가 앞에 붙는다 */
const CSS = `
.box { z-index: 2147483646; }
`;
