// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configure } from '../../../src/command/config.js';
import { setupSettings, registerSettings, openSettings, setConnections } from '../../../src/command/settings/index.js';
import { listCommands } from '../../../src/command/registry.js';
import { PROTOCOL } from 'arca-command-client/protocol';

const tick = () => new Promise((r) => setTimeout(r, 0));

/** @type {AbortController} */
let ac;
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  configure({ isDark: () => false, hostAttribute: 'data-arca-command', about: { name: '아카커맨드', version: '0.3.0', debug: true } });
  ac = new AbortController();
  setupSettings(ac.signal);
  setConnections(() => []);
});
afterEach(() => {
  ac.abort();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/**
 * bridge.js가 만드는 것처럼 값을 저장하는 설정 그룹 (항목 id는 명령어의 등록 키)
 * @param {Partial<import('../../../src/command/settings/index.js').SettingsScript>} [over]
 */
function script(over = {}) {
  const state = {
    enabled: { a: true, b: false },
    options: { a: { fast: false, mode: 'x' } },
    custom: {},
    common: { options: { mod: { note: false } }, custom: {} },
  };
  const s = {
    id: 'ta',
    name: '테스트 A',
    version: '1.0.0',
    items: [
      {
        id: 'a',
        name: '목록 명령어 (/ta, /에이)',
        description: '과일 목록',
        places: ['body', 'palette'],
        options: [
          { key: 'fast', label: '빠르게', type: 'toggle' },
          { key: 'mode', label: '방식', type: 'select', choices: [{ value: 'x', label: '엑스' }, { value: 'y', label: '와이' }] },
        ],
        actions: [{ key: 'go', label: '실행' }],
      },
      { id: 'b', name: '꾸미기', places: [] },
    ],
    common: [{ id: 'mod', title: '테스트 모듈', description: '모든 명령어에', options: [{ key: 'note', label: '메모', type: 'toggle' }], actions: [{ key: 'ping', label: '확인', busyText: '확인하는 중' }] }],
    read: () => structuredClone(state),
    setEnabled: vi.fn((id, v) => void (state.enabled[id] = v)),
    setOption: vi.fn((id, key, v) => {
      state.options[id] = { ...state.options[id], [key]: v };
      state.custom[id] = true;
    }),
    reset: vi.fn((id) => void delete state.custom[id]),
    runAction: vi.fn(async () => undefined),
    setCommonOption: vi.fn((id, key, v) => {
      state.common.options[id] = { ...state.common.options[id], [key]: v };
      state.common.custom[id] = true;
    }),
    resetCommon: vi.fn(() => void (state.common.custom = {})),
    runCommonAction: vi.fn(async (_id, key) => (key === 'ping' ? '응답했습니다' : undefined)),
    resetAll: vi.fn(() => {
      state.custom = {};
      state.common.custom = {};
    }),
    ...over,
  };
  registerSettings(/** @type {any} */ (s), ac.signal);
  return { s, state };
}

const root = () => /** @type {ShadowRoot} */ (document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot);
const $ = (sel) => /** @type {HTMLElement} */ (root().querySelector(sel));
const text = (node) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
/** 열린 설정 화면 (닫혀 있으면 null) */
function read() {
  const r = root();
  if (!r || r.querySelector('.backdrop')?.hidden) return null;
  return {
    views: [...r.querySelectorAll('[data-view]')].map((t) => text(t) + (t.getAttribute('aria-selected') === 'true' ? '*' : '')),
    options: [...r.querySelectorAll('.script-option')].map((o) => o.dataset.script + (o.getAttribute('aria-selected') === 'true' ? '*' : '')),
    nav: [...r.querySelectorAll('.nav > *')].map((t) =>
      t.classList.contains('divider')
        ? '---'
        : t.classList.contains('group-label')
        ? `[${text(t)}]`
        : [
            `${t.dataset.id ?? t.dataset.lib ?? t.dataset.info ?? ''}${t.getAttribute('aria-selected') === 'true' ? '*' : ''}`,
            text(t.querySelector('.tab-name') ?? t),
            text(t.querySelector('.state')),
          ].filter(Boolean).join(' '),
    ),
    detail: text(r.querySelector('.detail')),
    count: text(r.querySelector('.script-count')),
    note: r.querySelector('.note')?.textContent ?? '',
  };
}
const click = (sel) => $(sel).click();
/** 대화상자 안 요소에서 키를 누른다 @returns {KeyboardEvent} */
function key(k, target = /** @type {Element} */ (root().activeElement ?? $('.dialog')), shift = false) {
  const e = new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true, composed: true });
  target.dispatchEvent(e);
  return e;
}
const change = (sel, set) => {
  const el = /** @type {HTMLInputElement} */ ($(sel));
  set(el);
  el.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('명령어 보기', () => {
  it('스크립트를 이름순으로 두고 그 스크립트로 연다', () => {
    script();
    script({ id: 'tb', name: '가나 테스트', items: [{ id: 'z', name: '지', places: [] }], common: [] });
    openSettings('ta');
    const r = read();
    expect(r?.options).toEqual(['tb', 'ta*']);
    expect(r?.count).toBe('명령어 2개 · 공통 설정');
    expect(r?.views).toEqual(['명령어*', '정보']);
  });

  it('왼쪽 목록: 맨 위 공통 설정, 구분선, 명령어(이름의 괄호는 빼고 켜짐·꺼짐)', () => {
    script();
    openSettings('ta');
    expect(read()?.nav).toEqual(['#common* 공통 설정', '---', 'a 목록 명령어 켜짐', 'b 꾸미기 꺼짐']);
    expect(text($('.detail-title'))).toBe('공통 설정');
  });

  it('/settings 명령어로도 연다', async () => {
    script();
    await listCommands().find((c) => c.name === 'settings')?.run?.({ args: '', flags: {} });
    expect(read()).not.toBeNull();
  });

  it('명령어 상세: 사용 스위치·쓸 수 있는 곳·세부 설정, 끄면 세부 설정을 흐리게', () => {
    const { s } = script();
    openSettings('ta');
    click('[data-id="a"]');
    let r = read();
    expect(r?.detail).toContain('과일 목록');
    expect(r?.detail).toContain('✓ 게시물 작성');
    expect(r?.detail).toContain('✕ 댓글 작성');
    expect(/** @type {HTMLInputElement} */ ($('input[data-role="enabled"]')).checked).toBe(true);
    change('input[data-role="enabled"]', (x) => (x.checked = false));
    expect(s.setEnabled).toHaveBeenCalledWith('a', false);
    r = read();
    expect(r?.nav).toContain('a* 목록 명령어 꺼짐');
    expect(r?.detail).toContain('명령어를 켜면 세부 설정이 적용됩니다');
    expect($('.options.off')).not.toBeNull();
  });

  it('명령어 상세: 이름이 명령어와 다르면 제목 옆에 명령어를 보인다', () => {
    script({ items: [{ id: 'a', name: '트위터 링크', command: '/tw', places: [] }, { id: 'b', name: '/tb', command: '/tb', places: [] }] });
    openSettings('ta');
    click('[data-id="a"]');
    expect(text($('.detail-title'))).toBe('트위터 링크');
    expect(text($('.detail-head code.kind'))).toBe('/tw');
    click('[data-id="b"]');
    expect(text($('.detail-title'))).toBe('/tb');
    expect($('.detail-head code.kind')).toBeNull();
  });

  it('쓸 수 있는 곳의 이름은 엔진이 정하고, 스크립트가 보낸 이름은 쓰지 않는다', () => {
    script({ placeLabels: { body: { label: '가짜', title: '가짜' }, comment: { label: '가짜', title: '가짜' } } });
    openSettings('ta');
    click('[data-id="a"]');
    const r = read();
    expect(r?.detail).toContain('✓ 게시물 작성');
    expect(r?.detail).toContain('✕ 댓글 작성');
    expect(r?.detail).not.toContain('가짜');
    expect($('.place.on').title).toBe('글쓰기·글 수정 화면의 본문: 쓸 수 있습니다');
  });

  it('세부 설정이 없는 명령어도 쓸 수 있는 곳을 보인다', () => {
    script();
    openSettings('ta');
    click('[data-id="b"]');
    expect(read()?.detail).toContain('✕ 게시물 작성');
    expect(read()?.detail).toContain('세부 설정이 없는 명령어입니다');
  });

  it('세부 설정의 스위치·선택 상자는 스크립트의 setOption을 부르고, 바꾼 값이 있으면 기본값 버튼이 켜진다', () => {
    const { s } = script();
    openSettings('ta');
    click('[data-id="a"]');
    expect(/** @type {HTMLButtonElement} */ ($('[data-reset="a"]')).disabled).toBe(true);
    expect(/** @type {HTMLButtonElement} */ ($('.reset-all')).disabled).toBe(true);
    change('input[data-owner="a"][data-option="fast"]', (x) => (x.checked = true));
    expect(s.setOption).toHaveBeenLastCalledWith('a', 'fast', true);
    change('select[data-owner="a"][data-option="mode"]', (x) => (x.value = 'y'));
    expect(s.setOption).toHaveBeenLastCalledWith('a', 'mode', 'y');
    expect(/** @type {HTMLSelectElement} */ ($('select[data-option="mode"]')).value).toBe('y');
    expect(/** @type {HTMLButtonElement} */ ($('[data-reset="a"]')).disabled).toBe(false);
    expect(/** @type {HTMLButtonElement} */ ($('.reset-all')).disabled).toBe(false);
    click('[data-reset="a"]');
    expect(s.reset).toHaveBeenCalledWith('a');
    expect(/** @type {HTMLButtonElement} */ ($('[data-reset="a"]')).disabled).toBe(true);
  });

  it('Promise로 저장하면 끝난 뒤 다시 그린다', async () => {
    const state = { enabled: { a: true }, options: { a: { fast: false } }, custom: {} };
    /** @type {() => void} */
    let done = () => {};
    script({
      read: () => structuredClone(state),
      setOption: vi.fn(() => new Promise((r) => (done = () => {
        state.custom.a = true;
        r(undefined);
      }))),
      common: [],
    });
    openSettings('ta');
    click('[data-id="a"]');
    change('input[data-option="fast"]', (x) => (x.checked = true));
    expect(/** @type {HTMLButtonElement} */ ($('[data-reset="a"]')).disabled).toBe(true);
    done();
    await tick();
    expect(/** @type {HTMLButtonElement} */ ($('[data-reset="a"]')).disabled).toBe(false);
  });

  it('공통 설정: 섹션 제목·설명, 사용 스위치 없음, 값과 기본값은 공통 설정 함수로', () => {
    const { s } = script();
    openSettings('ta');
    expect(read()?.detail).toContain('테스트 모듈');
    expect(read()?.detail).toContain('모든 명령어에');
    expect($('input[data-role="enabled"]')).toBeNull();
    expect(/** @type {HTMLButtonElement} */ ($('[data-reset="#common"]')).disabled).toBe(true);
    change('input[data-owner="mod"][data-option="note"]', (x) => (x.checked = true));
    expect(s.setCommonOption).toHaveBeenLastCalledWith('mod', 'note', true);
    expect(s.setOption).not.toHaveBeenCalled();
    expect(/** @type {HTMLButtonElement} */ ($('[data-reset="#common"]')).disabled).toBe(false);
    expect(/** @type {HTMLButtonElement} */ ($('.reset-all')).disabled).toBe(false);
    click('[data-reset="#common"]');
    expect(s.resetCommon).toHaveBeenCalledWith();
    expect(s.reset).not.toHaveBeenCalled();
  });

  it('이 스크립트 모두 기본값으로는 resetAll을 부른다', () => {
    const { s } = script();
    openSettings('ta');
    click('[data-id="a"]');
    change('input[data-owner="a"][data-option="fast"]', (x) => (x.checked = true));
    click('.reset-all');
    expect(s.resetAll).toHaveBeenCalled();
    expect(/** @type {HTMLButtonElement} */ ($('.reset-all')).disabled).toBe(true);
  });

  it('동작 버튼: 하는 동안 막고 안내를 보이며, 돌려준 글자를 아래 줄에 보인다. 닫았다 열면 지운다', async () => {
    script();
    openSettings('ta');
    click('button.action[data-scope="common"][data-owner="mod"][data-action="ping"]');
    expect(read()?.note).toBe('확인하는 중');
    expect(/** @type {HTMLButtonElement} */ ($('button.action[data-action="ping"]')).disabled).toBe(true);
    await tick();
    expect(read()?.note).toBe('응답했습니다');
    expect(/** @type {HTMLButtonElement} */ ($('button.action[data-action="ping"]')).disabled).toBe(false);
    key('Escape');
    openSettings('ta');
    expect(read()?.note).toBe('');
  });

  it('동작이 실패하면 실패했다고 보인다', async () => {
    script({ runAction: vi.fn(async () => { throw new Error('안 됨'); }) });
    openSettings('ta');
    click('[data-id="a"]');
    click('button.action[data-owner="a"][data-action="go"]');
    await tick();
    expect(read()?.note).toBe('실행: 실패했습니다 (안 됨)');
  });
});

describe('키보드', () => {
  it('왼쪽 목록은 ↑↓·Home·End로 옮기고 끝에서 반대쪽으로 돈다 (구분선은 건너뜀)', () => {
    script();
    openSettings('ta');
    key('ArrowDown', $('[data-id="#common"]'));
    expect(read()?.nav[2]).toBe('a* 목록 명령어 켜짐');
    expect(root().activeElement).toBe($('[data-id="a"]'));
    key('End');
    expect(read()?.nav[3]).toMatch(/^b\*/);
    key('ArrowDown');
    expect(read()?.nav[0]).toMatch(/^#common\*/);
  });

  it('스크립트 드롭다운: ↓로 열어 지금 것을 강조, ↓·Enter로 고르고 포커스는 버튼에', () => {
    script();
    script({ id: 'tb', name: '테스트 B', common: [] });
    openSettings('ta');
    $('.picker-button').focus();
    key('ArrowDown');
    expect(/** @type {HTMLElement} */ ($('.script-menu')).hidden).toBe(false);
    expect($('.script-option.active')?.dataset.script).toBe('ta');
    key('ArrowDown');
    key('Enter');
    expect(/** @type {HTMLElement} */ ($('.script-menu')).hidden).toBe(true);
    expect(read()?.options).toEqual(['ta', 'tb*']);
    expect(root().activeElement).toBe($('.picker-button'));
  });

  it('드롭다운: 숫자로 그 번째를 고르고, Esc는 드롭다운만 닫는다', () => {
    script();
    script({ id: 'tb', name: '테스트 B', common: [] });
    openSettings('tb');
    $('.picker-button').focus();
    key('Enter');
    key('1');
    expect(read()?.options).toEqual(['ta*', 'tb']);
    key(' ');
    key('Escape');
    expect(/** @type {HTMLElement} */ ($('.script-menu')).hidden).toBe(true);
    expect(read()).not.toBeNull();
  });

  it('Esc는 대화상자를 닫고 열기 전 포커스로 돌려준다', () => {
    script();
    const button = document.createElement('button');
    document.body.append(button);
    button.focus();
    openSettings('ta');
    expect(key('Escape').defaultPrevented).toBe(true);
    expect(read()).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('보기 전환은 ←→로 옮긴다', () => {
    script();
    openSettings('ta');
    key('ArrowRight', $('[data-view="command"]'));
    expect(read()?.views).toEqual(['명령어', '정보*']);
    key('ArrowRight');
    expect(read()?.views).toEqual(['명령어*', '정보']);
  });

  it('Tab은 대화상자 안에서 돈다', () => {
    script();
    openSettings('ta');
    const items = [...root().querySelectorAll('.dialog button, .dialog input, .dialog select')].filter(
      (x) => !(/** @type {HTMLButtonElement} */ (x).disabled) && /** @type {HTMLElement} */ (x).tabIndex >= 0 && !x.closest('[hidden]'),
    );
    /** @type {HTMLElement} */ (items.at(-1)).focus();
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(root().activeElement).toBe(items[0]);
    expect(key('Tab', /** @type {Element} */ (items[0]), true).defaultPrevented).toBe(true);
    expect(root().activeElement).toBe(items.at(-1));
  });

  it('열 때는 항목이 아니라 대화상자에 포커스를 두고, 거기서 Tab·Shift+Tab은 대화상자 안으로 간다', () => {
    script();
    openSettings('ta');
    expect(root().activeElement).toBe($('.dialog'));
    const items = [...root().querySelectorAll('.dialog button, .dialog input, .dialog select')].filter(
      (x) => !(/** @type {HTMLButtonElement} */ (x).disabled) && /** @type {HTMLElement} */ (x).tabIndex >= 0 && !x.closest('[hidden]'),
    );
    expect(key('Tab', $('.dialog'), true).defaultPrevented).toBe(true);
    expect(root().activeElement).toBe(items.at(-1));
    $('.dialog').focus();
    key('Escape', $('.dialog'));
    expect(read()).toBeNull();
  });
});

describe('라이브러리 보기', () => {
  const missing = { service: 'tlib/calc', name: '계산기', version: '1.0.0', status: 'missing', installUrl: 'https://example.com/lib.user.js' };

  it('라이브러리를 주고받는 스크립트가 없으면 보기에 없다', () => {
    script();
    openSettings('ta');
    expect(read()?.views).toEqual(['명령어*', '정보']);
  });

  it('필요한 라이브러리가 없으면 드롭다운·보기 전환에 ⚠, 목록 아래 ⚠ 줄은 없는 라이브러리로 옮긴다', () => {
    script({ libraries: () => ({ provides: [], requires: [missing] }) });
    openSettings('ta');
    expect($('.picker-button .script-warn')).not.toBeNull();
    expect(read()?.views).toEqual(['명령어*', '라이브러리⚠ 1', '정보']);
    expect(text($('.nav-warn'))).toBe('⚠ 필요한 라이브러리 1개 · 보기');
    click('.nav-warn');
    const r = read();
    expect(r?.views[1]).toMatch(/\*$/);
    expect(r?.nav[0]).toBe('#missing* 없는 라이브러리 ⚠ 1');
    expect(r?.detail).toContain('tlib/calc');
    expect(r?.detail).toContain('⚠ 없음');
    expect(r?.detail).toContain('설치하기');
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    click('[data-install]');
    expect(open).toHaveBeenCalledWith('https://example.com/lib.user.js', '_blank', 'noopener');
  });

  it('라이브러리 스크립트(기능 없이 제공만)는 드롭다운에 없고 열면 라이브러리 보기로', () => {
    script();
    script({ id: 'tlib', name: '라이브러리', items: [], common: [], libraries: () => ({ provides: [{ name: 'tlib/calc', version: '1.2.0', description: '계산', users: [{ id: 'ta', name: '테스트 A' }] }], requires: [] }) });
    openSettings('tlib');
    const r = read();
    expect(r?.views).toEqual(['명령어', '라이브러리*', '정보']);
    expect(r?.nav).toEqual(['tlib* 라이브러리 v1.0.0']);
    expect(r?.detail).toContain('라이브러리 스크립트');
    expect(r?.detail).toContain('tlib/calc');
    expect(r?.detail).toContain('쓰는 스크립트');
    // 쓰는 스크립트 칩을 누르면 그 스크립트로 (라이브러리 보기에 없으면 명령어 보기)
    click('[data-script-link="ta"]');
    expect(read()?.views[0]).toBe('명령어*');
    expect(read()?.options).toEqual(['ta*']);
  });
});

describe('정보 보기', () => {
  it('스크립트가 없어도 정보 보기로 열리고, 엔진의 버전·빌드·메시지 프로토콜 버전·바로 가기를 보인다', () => {
    configure({ about: { name: '아카커맨드', version: '0.3.0', debug: true, links: [{ label: '릴리스 노트', url: 'https://example.com/releases' }] } });
    openSettings();
    const r = read();
    expect(r?.views).toEqual(['정보*']);
    expect(r?.nav).toEqual(['#self* 아카커맨드 v0.3.0']);
    expect(r?.detail).toContain('디버그 빌드');
    expect(r?.detail).toContain(`메시지 프로토콜 버전`);
    expect(r?.detail).toContain('릴리스 노트');
    expect(/** @type {HTMLElement} */ ($('.copy-info')).hidden).toBe(false);
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    click('[data-open]');
    expect(open).toHaveBeenCalledWith('https://example.com/releases', '_blank', 'noopener');
  });

  it('새 버전 확인: 최신·새 버전(업데이트하기)·실패', async () => {
    const checkUpdate = vi.fn().mockResolvedValueOnce({ latest: '0.3.0', newer: false }).mockResolvedValueOnce({ latest: '0.4.0', newer: true, installUrl: 'https://example.com/new.user.js' });
    configure({ about: { name: '아카커맨드', version: '0.3.0', debug: false, checkUpdate } });
    openSettings();
    click('[data-update-check]');
    expect(read()?.detail).toContain('확인하는 중…');
    await tick();
    expect(read()?.detail).toContain('✓ 최신 버전 (v0.3.0)');
    click('[data-update-check]');
    await tick();
    expect(read()?.detail).toContain('새 버전 v0.4.0');
    expect($('[data-install]')?.dataset.install).toBe('https://example.com/new.user.js');
    checkUpdate.mockRejectedValueOnce(new Error('네트워크'));
    configure({ about: { name: '아카커맨드', version: '0.3.0', debug: false, checkUpdate } });
  });

  it('버전 정보 복사는 엔진·이어진 스크립트·브라우저를 한 번에', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    setConnections(() => [{ id: 'ta', name: '테스트 A', version: '1.0.0', protocol: PROTOCOL, compatible: true, commands: 2 }]);
    openSettings();
    click('.copy-info');
    await tick();
    expect(writeText.mock.calls[0][0]).toMatch(new RegExp(`^아카커맨드 0\\.3\\.0 \\(디버그 빌드\\) · 메시지 프로토콜 버전 ${PROTOCOL}\\n테스트 A 1\\.0\\.0\\n`));
    expect(read()?.note).toBe('버전 정보를 복사했습니다');
  });

  it('이어진 스크립트: 버전·✓ 호환·명령어 수, 명령어 설정 보기로 옮겨 간다', () => {
    script();
    setConnections(() => [{ id: 'ta', name: '테스트 A', version: '1.0.0', protocol: PROTOCOL, compatible: true, commands: 3 }]);
    openSettings('ta');
    expect($('.scripts').hidden).toBe(false);
    click('[data-view="info"]');
    expect($('.scripts').hidden).toBe(true);
    click('[data-info="ta"]');
    const r = read();
    expect(r?.nav).toEqual(['#self 아카커맨드 v0.3.0', '---', '[로드된 스크립트]', 'ta* 테스트 A v1.0.0']);
    expect(r?.detail).toContain('아카커맨드와 이어져 있습니다');
    expect(r?.detail).toContain('✓ 호환');
    expect(r?.detail).toContain('3개');
    click('[data-info-open="ta"]');
    expect(read()?.views[0]).toBe('명령어*');
    expect($('.scripts').hidden).toBe(false);
  });

  it('메시지 프로토콜 버전이 다른 스크립트는 ⚠ 호환성과 어느 쪽을 업데이트할지', () => {
    setConnections(() => [
      { id: 'old', name: '옛스크립트', version: '0.1.0', protocol: PROTOCOL - 1, compatible: false, commands: 0 },
      { id: 'new', name: '새스크립트', version: '9.0.0', protocol: PROTOCOL + 1, compatible: false, commands: 0 },
    ]);
    openSettings();
    let r = read();
    expect(r?.views).toEqual(['정보⚠ 2*']);
    expect(r?.nav).toContain('old 옛스크립트 ⚠ 호환성');
    click('[data-info="old"]');
    r = read();
    expect(r?.detail).toContain('호환되지 않아 이어지지 않았습니다');
    expect(r?.detail).toContain('⚠ 옛스크립트를 업데이트해야 합니다');
    click('[data-info="new"]');
    expect(read()?.detail).toContain('⚠ 아카커맨드를 업데이트해야 합니다');
    expect(read()?.detail).toContain(`${PROTOCOL + 1} ⚠`);
  });
});
