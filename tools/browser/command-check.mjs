// 아카커맨드의 기능을 실제 페이지에서 모두 테스트한다. 다른 저장소 없이 이 저장소의 테스트 클라이언트(packages/test-client)로 한다.
//   node tools/browser/command-check.mjs [--firefox] [basic|scenarios|library|all]
//   basic: 명령어 팔레트(/thost·/tlist·/tb·/tpanel)·설정 탭과 공통 설정(동작 버튼), 글쓰기 본문의 후보 목록·옵션·힌트·그리드·후보 이미지·두 번째 단계·
//          늦은 데이터(refresh)·결과 값(write·remove·open·Promise)·입력 필드 직접 다루기·Ctrl+Enter·이미지 업로드, 댓글창
//   scenarios: 아카커맨드 없음(안내 배너·닫기·다시 보지 않기)·지연 로드, 클라이언트가 지연 로드·하나뿐, 프로토콜 버전이 다른 스크립트·아카커맨드
//   library: 라이브러리(provide·use, 테스트 A가 제공하고 B의 /tbl이 쓴다). 호출·JSON·오류·시간 초과·파일·설정 화면(라이브러리 보기·
//            라이브러리 스크립트 모킹)·남의 이름 막기,
//            제공 쪽 없음(안내 배너·다시 보지 않기)·지연 로드·버전 불일치·옛 아카커맨드 모킹·끄면 사라짐(signal abort)·HMR 재등록
//   (all = basic + scenarios + library)
// 테스트용 개발 서버(`pnpm dev:test`)의 스크립트를 설치(`browser:install`)해 두고 쓴다. 테스트 채널은 아카라이브 메인 페이지에서 처음 보이는 채널이다.
// scenarios는 디버그 빌드의 시작 지연 장치(platform/debug-gate.js, localStorage `arca-command:debug-start:<id>`)로 뜨는 순서를 바꾼다.
// 사이트에 남는 동작은 하지 않는다 (글·댓글 등록 없음, 쓴 본문·댓글은 비운다. withBrowser가 쓰기 요청도 막는다: /tupload는 "올리지 못함"이 맞다).
// 브라우저는 닫지 않는다. 닫을지는 턴이 끝날 때 정한다.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { articleLinkSelector, devPorts, findTestChannel, handleDialogs, ignoreBrokenPipe, openPage, pickBrowser, releasePage, scriptLogPrefix } from './profiles.mjs';

ignoreBrokenPipe();
const { mod, rest } = await pickBrowser();
const { withBrowser } = mod;
const what = rest[0] ?? 'all';

/** 테스트 클라이언트 두 판 (packages/test-client/src/variant.js) */
const A = { id: 'arca-command-test', name: '아카커맨드 테스트' };
const B = { id: 'arca-command-test-b', name: '아카커맨드 테스트 B' };
const IDS = ['arca-command', A.id, B.id];

const served = Object.keys(devPorts());
const lacking = IDS.filter((id) => !served.includes(id));
if (lacking.length) throw new Error(`테스트 서버에 ${lacking.join(', ')}이(가) 없다. \`pnpm dev:test\`를 다시 띄운 뒤 \`pnpm browser:install\``);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'OK ' : 'FAIL'} ${name}${extra ? ` — ${String(extra).slice(0, 300)}` : ''}`);
  if (!ok) fails++;
};
/** 테스트할 채널의 글 목록 주소 (withBrowser 안에서 정한다) */
let LIST = '';

/** 섀도 호스트의 shadow 글자 */
const hostText = (page, name) =>
  page.evaluate((n) => {
    const h = [...document.querySelectorAll(`[data-arca-command="${n}"]`)].find((x) => x.shadowRoot);
    if (!h?.shadowRoot) return null;
    // <style>의 글자는 빼고 읽는다
    return [...h.shadowRoot.childNodes].filter((c) => c.nodeName !== 'STYLE').map((c) => c.textContent).join(' ').replace(/\s+/g, ' ').trim();
  }, name);
/** 섀도 호스트의 보이는 목록 항목 */
const options = (page, name) =>
  page.evaluate((n) => {
    const h = [...document.querySelectorAll(`[data-arca-command="${n}"]`)].find((x) => x.shadowRoot);
    if (!h) return null;
    const panel = h.shadowRoot.querySelector('[role="dialog"], .palette, .picker');
    if (panel && panel.hidden) return [];
    return [...h.shadowRoot.querySelectorAll('[role="option"]')].map((o) => o.textContent.replace(/\s+/g, ' ').trim());
  }, name);
/** 입력 필드 피커(command-list)의 모양: 열렸는지·목록/그리드·항목·이미지(canvas) 수·글자 */
const picker = (page) =>
  page.evaluate(() => {
    const h = document.querySelector('[data-arca-command="command-list"]');
    const p = h?.shadowRoot?.querySelector('.picker');
    if (!p || p.hidden) return { open: false, layout: null, items: [], canvases: 0, text: '' };
    return {
      open: true,
      layout: p.dataset.layout,
      items: [...p.querySelectorAll('[role="option"]')].map((o) => o.textContent.replace(/\s+/g, ' ').trim()),
      canvases: p.querySelectorAll('canvas').length,
      text: p.textContent.replace(/\s+/g, ' ').trim(),
    };
  });

/** 명령어 팔레트를 열어 명령어 이름 목록 */
async function paletteNames(page) {
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('/');
  await sleep(700);
  const names = (await options(page, 'command-palette')) ?? [];
  await page.keyboard.press('Escape');
  await sleep(300);
  return names.map((n) => (n.match(/^\/[a-z]+/) ?? [n])[0]);
}

/** 명령어 팔레트에 글자를 치고 Enter (팔레트는 실행 뒤 닫힌다) */
async function paletteRun(page, text, wait = 900) {
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('/');
  await sleep(500);
  await page.keyboard.type(text);
  await sleep(900);
  await page.keyboard.press('Enter');
  await sleep(wait);
}

/** 설정 화면을 열어(openSettings 메시지) 탭과 항목을 읽고 닫는다 */
async function settingsTabs(page, id) {
  await page.evaluate((sid) => window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'openSettings', id: sid, c: 'test#1' }) })), id);
  await sleep(700);
  const r = await readSettings(page);
  await page.keyboard.press('Escape');
  await sleep(300);
  return r;
}
const readSettings = (page) =>
  page.evaluate(() => {
    const h = document.querySelector('[data-arca-command="settings-panel"]');
    if (!h?.shadowRoot || h.shadowRoot.querySelector('.dialog')?.closest('[hidden]')) return null;
    const root = h.shadowRoot;
    return {
      tabs: [...root.querySelectorAll('[data-script]')].map((t) => t.textContent.replace(/\s+/g, ' ').trim().replace(/v[\d.]+⚠?$/, '') + (t.getAttribute('aria-selected') === 'true' ? '*' : '')),
      warnTabs: [...root.querySelectorAll('[data-script]')].filter((t) => t.querySelector('.script-warn')).map((t) => t.dataset.script),
      items: [...root.querySelectorAll('[data-id], [data-lib], [data-info]')].map((t) => t.dataset.id ?? t.dataset.lib ?? t.dataset.info),
      states: [...root.querySelectorAll('.nav .tab')].map((t) => t.querySelector('.state')?.textContent ?? ''),
      copy: !root.querySelector('.copy-info')?.hidden,
      dividers: root.querySelectorAll('.nav .divider').length,
      views: root.querySelector('.views')?.hidden ? null : [...root.querySelectorAll('[data-view]')].map((t) => t.textContent.trim() + (t.getAttribute('aria-selected') === 'true' ? '*' : '')),
      detail: root.querySelector('.detail')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    };
  });

/** 설정 화면을 열어 정보 보기로 옮기고(id가 있으면 그 스크립트를 골라) 읽는다. 닫지 않는다 */
async function readInfo(page, id) {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'openSettings', c: 'test#1' }) })));
  await sleep(700);
  await clickSettings(page, '[data-view="info"]');
  await sleep(300);
  if (id) {
    await clickSettings(page, `[data-info="${id}"]`);
    await sleep(300);
  }
  return readSettings(page);
}

/** 열린 설정 화면에서 누른다 (보기 전환·항목 등) @param {string} selector */
const clickSettings = (page, selector) =>
  page.evaluate((sel) => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector(sel))?.click(), selector);

/** 스크립트 로그를 모은다 (클라이언트의 console.error는 `[<이름>]`으로 시작한다) */
function collectLogs(page) {
  const logs = [];
  page.on('console', (m) => {
    const t = m.text();
    if (scriptLogPrefix(t) || /\[아카커맨드 테스트( B)?\]/.test(t)) logs.push(t);
  });
  return logs;
}

/** 시작 지연 장치 (platform/debug-gate.js) */
async function setGates(page, gates) {
  await page.evaluate(
    (g, ids) => {
      for (const id of ids) {
        const v = g[id];
        if (v == null) localStorage.removeItem(`arca-command:debug-start:${id}`);
        else localStorage.setItem(`arca-command:debug-start:${id}`, String(v));
      }
    },
    gates,
    IDS,
  );
}

/** 본문을 비우고 첫 줄에 커서를 둔다 (임시 저장에서 되살아난 본문이 있을 수 있다) */
async function clearBody(page) {
  await page.evaluate(() => {
    const el = /** @type {HTMLElement} */ (document.querySelector('.fr-element'));
    el.innerHTML = '<p><br></p>';
    el.focus();
    const r = document.createRange();
    r.setStart(/** @type {Element} */ (el.firstElementChild), 0);
    r.collapse(true);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(r);
  });
}
const bodyHtml = (page) => page.$eval('.fr-element', (e) => e.innerHTML);

async function basic(browser) {
  const page = await openPage(browser);
  handleDialogs(page);
  const logs = collectLogs(page);
  try {
    // --- 글 목록: 명령어 팔레트·설정 화면
    await page.goto(LIST, { waitUntil: 'domcontentloaded' });
    await setGates(page, {});
    // 세 스크립트가 모두 이어질 때까지 (개발 서버라 처음에는 늦을 수 있다)
    await sleep(6000);
    const names = await paletteNames(page);
    check('명령어 팔레트: 두 스크립트의 명령어와 /settings', ['/settings', '/tlist', '/thost', '/tpanel', '/tb'].every((n) => names.includes(n)), names.join(' '));
    check('명령어 팔레트: 팔레트에서 못 쓰는 명령어는 없음', !names.includes('/tgrid') && !names.includes('/ttarget'), names.join(' '));

    const s = await settingsTabs(page, A.id);
    check('설정 탭은 이름순, 테스트로 열면 그 탭', s?.tabs.join(',') === `${A.name}*,${B.name}`, JSON.stringify(s?.tabs));
    check(
      '설정 목록: 맨 위 공통 설정, 구분선 아래 기능 (의존 모듈은 항목이 아님)',
      !!s && s.items[0] === '#common' && s.dividers === 1 && ['list-command', 'grid-command', 'host-command'].every((id) => s.items.includes(id)) && !s.items.includes('test-module'),
      JSON.stringify(s?.items),
    );
    check('보기 전환: 명령어 | 라이브러리 | 정보 (A가 라이브러리를 제공)', s?.views?.join(',') === '명령어*,라이브러리,정보', JSON.stringify(s?.views));

    // 정보 보기: 아카커맨드 자신과 이어진 스크립트의 버전, 버전 정보 복사, 그 스크립트의 설정으로
    const info = await readInfo(page);
    check(
      '정보 보기: 아카커맨드·이어진 스크립트 목록, 버전·메시지 프로토콜 버전, 버전 정보 복사',
      !!info && info.items[0] === '#self' && info.items.slice(1).sort().join(',') === [A.id, B.id].sort().join(',') &&
        info.detail.startsWith('아카커맨드') && info.detail.includes('메시지 프로토콜 버전') && /(디버그|배포) 빌드/.test(info.detail) && info.detail.includes('릴리스 노트') && info.copy,
      JSON.stringify(info),
    );
    await clickSettings(page, '[data-update-check]');
    await sleep(4000);
    const upd = await readSettings(page);
    check('정보 보기: 새 버전 확인 (GitHub 최신 Release와 견줌)', !!upd && /최신 버전 \(v[\d.]+\)|새 버전 v[\d.]+/.test(upd.detail), upd?.detail);
    await clickSettings(page, `[data-info="${A.id}"]`);
    await sleep(300);
    const infoA = await readSettings(page);
    check('정보 보기: 스크립트를 고르면 버전·✓ 호환·명령어 수', !!infoA && infoA.detail.startsWith(A.name) && infoA.detail.includes('✓ 호환') && /명령어\s*\d+개/.test(infoA.detail), infoA?.detail);
    await clickSettings(page, `[data-info-open="${A.id}"]`);
    await sleep(300);
    const backA = await readSettings(page);
    check('정보 보기: 명령어 설정 보기 → 명령어 보기의 그 스크립트', backA?.views?.[0] === '명령어*' && backA.tabs[0] === `${A.name}*` && !backA.copy, JSON.stringify(backA));
    await page.keyboard.press('Escape');
    await sleep(300);

    // 공통 설정: 의존 모듈이 섹션으로 보이고, 세부 설정·기본값·동작 버튼이 스크립트의 함수를 호출한다
    await page.evaluate((sid) => window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'openSettings', id: sid, c: 'test#1' }) })), A.id);
    await sleep(700);
    await clickSettings(page, '[data-id="#common"]');
    await sleep(400);
    const common = await readSettings(page);
    check('공통 설정: 의존 모듈의 이름·설명이 섹션으로, 사용 스위치 없음', !!common && common.detail.startsWith('공통 설정') && common.detail.includes('테스트 모듈') && !common.detail.includes('사용'), common?.detail);
    const resetState = () =>
      page.evaluate(() => /** @type {HTMLButtonElement | null} */ (document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('[data-reset="#common"]'))?.disabled);
    await clickSettings(page, 'input[data-owner="test-module"][data-option="note"]');
    await sleep(500);
    const changed = await resetState();
    await clickSettings(page, '[data-reset="#common"]');
    await sleep(500);
    check('공통 설정: 값을 바꾸면 기본값 버튼이 켜지고, 누르면 되돌아감', changed === false && (await resetState()) === true, `${changed} → ${await resetState()}`);
    const readNote = () => page.evaluate(() => document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('.note')?.textContent ?? null);
    const idleNote = await readNote();
    check('아래 줄 안내는 동작 버튼을 누르기 전에는 비어 있음', idleNote === '', JSON.stringify(idleNote));
    await clickSettings(page, 'button.action[data-owner="test-module"][data-action="ping"]');
    await sleep(1800);
    const note = (await readNote()) ?? '';
    check('공통 설정 동작 버튼 → 스크립트가 돌려준 안내', note.includes('응답했습니다'), note);

    // 스크립트 드롭다운: 키로 열고 옮기고 고르기, Esc는 드롭다운부터 닫는다
    const scriptPicker = () =>
      page.evaluate(() => {
        const root = document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot;
        const menu = /** @type {HTMLElement | null} */ (root?.querySelector('.script-menu'));
        const r = menu && !menu.hidden ? menu.getBoundingClientRect() : null;
        return {
          open: !!r,
          inView: !!r && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth,
          active: root?.querySelector('.script-option.active')?.getAttribute('data-script') ?? null,
          current: root?.querySelector('.script-option[aria-selected="true"]')?.getAttribute('data-script') ?? null,
          focused: !!root?.activeElement?.classList.contains('picker-button'),
          dialog: !root?.querySelector('.backdrop')?.hidden,
        };
      });
    await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('.picker-button'))?.focus());
    await page.keyboard.press('ArrowDown');
    await sleep(200);
    const p1 = await scriptPicker();
    check('드롭다운: ↓로 열면 지금 스크립트를 강조하고 화면 안에', p1.open && p1.inView && p1.active === A.id, JSON.stringify(p1));
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await sleep(300);
    const p2 = await scriptPicker();
    check('드롭다운: ↓·Enter로 다음 스크립트를 고르면 닫히고 포커스는 버튼', !p2.open && p2.current === B.id && p2.focused, JSON.stringify(p2));
    await page.keyboard.press('Enter');
    await page.keyboard.press('1');
    await sleep(300);
    const p3 = await scriptPicker();
    check('드롭다운: Enter로 열고 숫자 1로 첫 스크립트', !p3.open && p3.current === A.id, JSON.stringify(p3));
    await page.keyboard.press('Space');
    await page.keyboard.press('Escape');
    await sleep(300);
    const p4 = await scriptPicker();
    check('드롭다운: Esc는 드롭다운만 닫고 설정 화면은 그대로', !p4.open && p4.dialog && p4.focused, JSON.stringify(p4));
    await page.keyboard.press('Escape');
    await sleep(300);
    await page.evaluate((sid) => window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'openSettings', id: sid, c: 'test#1' }) })), A.id);
    await sleep(700);
    const reopenedNote = await readNote();
    check('설정 화면을 닫았다 열면 동작 버튼 결과 안내가 지워짐', reopenedNote === '', JSON.stringify(reopenedNote));
    await page.keyboard.press('Escape');
    await sleep(300);

    await paletteRun(page, 'thost 알림');
    check('팔레트 /thost 알림 → 알림(toast)', (await hostText(page, 'toast'))?.includes('thost: 알림'), await hostText(page, 'toast'));
    await paletteRun(page, 'thost 상태');
    const st = await hostText(page, 'toast');
    check('팔레트 /thost 상태 → 연결·페이지·호스트 서비스', !!st && st.includes('ready · list') && st.includes('upload'), st);
    await paletteRun(page, 'tlist 바나');
    check('팔레트 /tlist 바나 → 고른 후보로 run', (await hostText(page, 'toast'))?.includes('tlist: 바나나'), await hostText(page, 'toast'));
    await paletteRun(page, '테스트목록 키');
    check('별명 /테스트목록', (await hostText(page, 'toast'))?.includes('tlist: 키위'), await hostText(page, 'toast'));
    await paletteRun(page, 'tb');
    check('팔레트 /tb (두 번째 스크립트)', (await hostText(page, 'toast'))?.includes('tb: 실행'), await hostText(page, 'toast'));
    await paletteRun(page, 'thost 설정');
    const s2 = await readSettings(page);
    check('/thost 설정 → 이 스크립트의 탭으로 설정 화면', s2?.tabs.includes(`${A.name}*`), JSON.stringify(s2?.tabs));
    await page.keyboard.press('Escape');
    await sleep(300);
    await paletteRun(page, 'tpanel');
    const panel = await page.evaluate(() => {
      const h = document.querySelector('[data-arca-command="test-panel"]');
      const dark = document.documentElement.classList.contains('theme-dark');
      return h ? { theme: /** @type {HTMLElement} */ (h).dataset.theme, dark, text: h.shadowRoot?.textContent ?? '' } : null;
    });
    check('팔레트 /tpanel → 기능의 화면 (사이트 테마·호스트 속성)', !!panel && panel.theme === (panel.dark ? 'dark' : 'light') && panel.text.includes('ready'), JSON.stringify(panel));
    // 열린 동안 사이트 테마를 바꾸면 아카커맨드가 호스트의 data-theme을 바꿔 준다
    const flipped = await page.evaluate(async () => {
      const html = document.documentElement;
      const dark = html.classList.contains('theme-dark');
      html.classList.toggle('theme-dark', !dark);
      html.classList.toggle('theme-light', dark);
      await new Promise((r) => setTimeout(r, 600));
      const theme = /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="test-panel"]'))?.dataset.theme;
      html.classList.toggle('theme-dark', dark);
      html.classList.toggle('theme-light', !dark);
      return { before: dark ? 'dark' : 'light', after: theme };
    });
    check('열린 화면이 사이트 테마를 따라감', flipped.after !== flipped.before, JSON.stringify(flipped));
    await page.keyboard.press('Escape');
    await sleep(300);
    check('Esc → 화면 닫힘', !(await page.$('[data-arca-command="test-panel"]')));

    // --- 글쓰기 본문
    await page.goto(`${LIST}/write`, { waitUntil: 'domcontentloaded' });
    await sleep(4500);
    const hasEditor = await page.$('.fr-element');
    check('글쓰기 화면 본문 에디터', !!hasEditor, page.url());
    if (hasEditor) {
      // 사용자처럼 본문을 눌러 커서를 둔다 (page.focus만 하면 갓 연 에디터의 커서가 <p> 밖에 있다)
      await page.click('.fr-element');
      await sleep(300);
      await clearBody(page);

      // 후보 목록·검색어·맞은 자리·고르면 HTML로
      await page.keyboard.type('/tlist 사');
      await sleep(1000);
      const p1 = await picker(page);
      check('/tlist 사 → 목록에 사과', p1.layout === 'list' && p1.items.some((o) => o.includes('사과')), p1.items.join(' | '));
      await page.keyboard.press('Enter');
      await sleep(600);
      check('고르면 본문에 HTML (write.html)', (await bodyHtml(page)).includes('data-test="tlist">사과 apple'), (await bodyHtml(page)).slice(0, 200));

      // 옵션: -u(값 없음)·-n 1(값)
      await page.keyboard.type(' /tlist -u -n 1 바');
      await sleep(1000);
      const p2 = await picker(page);
      check('/tlist -u -n 1 바 → 후보 하나', p2.items.length === 1, p2.items.join(' | '));
      await page.keyboard.press('Enter');
      await sleep(600);
      check('플래그가 pick까지 감 (-u → BANANA)', (await bodyHtml(page)).includes('BANANA'));

      // 잘못 쓴 값 → 후보 대신 힌트
      await page.keyboard.type(' /tlist -n x 사');
      await sleep(1000);
      const p3 = await picker(page);
      check('/tlist -n x 사 → 후보 대신 힌트(hint)', p3.text.includes('-n에는'), p3.text);
      await page.keyboard.press('Escape');
      await sleep(300);

      // Ctrl+Enter: 목록을 둔 채 알림만
      await page.keyboard.type(' /tlist 키');
      await sleep(1000);
      await page.keyboard.down('Control');
      await page.keyboard.press('Enter');
      await page.keyboard.up('Control');
      await sleep(600);
      check('Ctrl+Enter → 알림, 목록은 열린 채', (await hostText(page, 'toast'))?.includes('키위 (Ctrl+Enter)') && (await picker(page)).open, await hostText(page, 'toast'));
      await page.keyboard.press('Escape');
      await sleep(300);
      await clearBody(page);

      // 그리드: 그룹·이미지·검색·두 번째 단계
      await page.keyboard.type('/tgrid');
      await sleep(800);
      await page.keyboard.press('Enter');
      await sleep(1500);
      const g1 = await picker(page);
      check('/tgrid Enter → 그리드와 그룹', g1.layout === 'grid' && g1.items.length === 8 && ['빨강', '노랑'].every((x) => g1.text.includes(x)), `${g1.layout} ${g1.items.length}`);
      check('후보 이미지(picture) → canvas', g1.canvases > 0, g1.canvases);
      await page.keyboard.type('사과');
      await sleep(800);
      await page.keyboard.press('Enter');
      await sleep(700);
      const g2 = await picker(page);
      check('두 번째 단계(options) → 품종 목록', g2.layout === 'list' && g2.items.some((o) => o.includes('풋사과')), g2.items.join(' | '));
      await page.keyboard.press('Enter');
      await sleep(600);
      check('두 번째 단계에서 고른 것이 들어감', (await bodyHtml(page)).includes('사과 풋사과'), (await bodyHtml(page)).slice(0, 200));

      // 늦은 데이터: 힌트 → refresh() → 목록
      await page.keyboard.type(' /tasync');
      await sleep(800);
      await page.keyboard.press('Enter');
      await sleep(400);
      const a1 = await picker(page);
      check('/tasync → 처음에는 불러오는 중', a1.text.includes('불러오는 중'), a1.text);
      await sleep(1800);
      const a2 = await picker(page);
      check('데이터가 오면 refresh()로 목록 (Promise 후보)', a2.items.some((o) => o.includes('늦은 하나')), a2.items.join(' | '));
      await page.keyboard.press('Enter');
      await sleep(600);
      check('늦은 후보를 고르면 들어감', (await bodyHtml(page)).includes('tasync 하나'));
      await clearBody(page);

      // 결과 값
      await page.keyboard.type('/tresult');
      await sleep(800);
      await page.keyboard.press('Enter');
      await sleep(700);
      const r1 = await picker(page);
      check('/tresult Enter → 목록(enter: list)', r1.items.length === 5, r1.items.join(' | '));
      await page.keyboard.press('Enter');
      await sleep(600);
      check('write → 바꿔 씀', (await bodyHtml(page)).includes('data-test="tresult"'));
      await page.keyboard.type(' /tresult 지우기');
      await sleep(900);
      await page.keyboard.press('Enter');
      await sleep(600);
      check('remove → 명령어 글자 지움', !(await bodyHtml(page)).includes('/tresult'), (await bodyHtml(page)).slice(0, 200));
      await page.keyboard.type(' /tresult 늦게');
      await sleep(900);
      await page.keyboard.press('Enter');
      await sleep(900);
      check('Promise → 늦게 바꿔 씀', (await bodyHtml(page)).includes('data-test="tresult-later"'));
      await page.keyboard.type(' /tresult 그리드');
      await sleep(900);
      await page.keyboard.press('Enter');
      await sleep(700);
      check('open: grid → 그리드로', (await picker(page)).layout === 'grid');
      await page.keyboard.press('Escape');
      await sleep(300);
      await clearBody(page);

      // 입력 필드 직접 다루기·두 번째 스크립트
      await page.keyboard.type('/ttarget');
      await sleep(800);
      await page.keyboard.press('Enter');
      await sleep(800);
      const t1 = await bodyHtml(page);
      check('/ttarget → target().remove + insertHtml', t1.includes('data-test="ttarget"') && !t1.includes('/ttarget'), t1.slice(0, 200));
      await page.keyboard.type(' /tb');
      await sleep(800);
      await page.keyboard.press('Enter');
      await sleep(600);
      check('/tb (두 번째 스크립트) → 본문에', (await bodyHtml(page)).includes('data-test="tb"'));

      // 이미지 업로드 (테스트 브라우저는 아카라이브 쓰기 요청을 막으므로 "올리지 못함"까지 온다)
      await page.keyboard.type(' /tupload');
      await sleep(800);
      await page.keyboard.press('Enter');
      await sleep(4000);
      const up = await hostText(page, 'toast');
      check('/tupload → upload 호출·결과 알림', !!up && /tupload: (올림|올리지 못함)/.test(up), up);

      await page.$eval('.fr-element', (e) => (e.innerHTML = '<p><br></p>'));
    }

    // --- 글 보기 댓글창
    await page.goto(LIST, { waitUntil: 'domcontentloaded' });
    await sleep(2500);
    const href = await page.$eval(articleLinkSelector(LIST), (a) => /** @type {HTMLAnchorElement} */ (a).href).catch(() => null);
    if (href) {
      await page.goto(href, { waitUntil: 'domcontentloaded' });
      await sleep(4000);
      const box = await page.$('textarea.reply-form-textarea');
      if (box) {
        await page.focus('textarea.reply-form-textarea');
        await page.keyboard.type('/tlist 사');
        await sleep(1000);
        const c1 = await picker(page);
        check('댓글창 /tlist 사 → 목록', c1.items.some((o) => o.includes('사과')), c1.items.join(' | '));
        // 목록이 열려 있을 때만 Enter를 누른다 (닫혀 있으면 Enter가 사이트로 가 댓글 등록을 시도한다)
        if (c1.open) await page.keyboard.press('Enter');
        await sleep(500);
        const v1 = await page.$eval('textarea.reply-form-textarea', (t) => /** @type {HTMLTextAreaElement} */ (t).value).catch(() => '');
        check('댓글창에서는 글자로 (write.text)', v1.includes('사과 apple') && !v1.includes('<b'), v1);
        await page.keyboard.type('/ttarget');
        await sleep(800);
        if ((await picker(page)).open) await page.keyboard.press('Enter');
        await sleep(600);
        const v2 = await page.$eval('textarea.reply-form-textarea', (t) => /** @type {HTMLTextAreaElement} */ (t).value).catch(() => '');
        check('댓글창 /ttarget → 그 자리에 글자', v2.includes('ttarget 넣음') && !v2.includes('/ttarget'), v2);
        // 쓴 글자를 지운다 (등록하지 않는다)
        await page.$eval('textarea.reply-form-textarea', (t) => {
          /** @type {HTMLTextAreaElement} */ (t).value = '';
          /** @type {HTMLTextAreaElement} */ (t).blur();
        }).catch(() => {});
      } else console.log('(댓글창 없음: 로그인하지 않았거나 댓글을 막은 글)');
    }
    // /tupload의 "올리지 못함"은 테스트 브라우저가 막아서 생기는 기대한 결과다
    const errs = logs.filter((l) => /오류|error/i.test(l) && !l.includes('tupload: 올리지 못함'));
    check('스크립트 오류 로그 없음', errs.length === 0, errs.join(' / '));
  } finally {
    await releasePage(browser, page);
  }
}

/** 아카커맨드가 없을 때의 안내 배너 (command-client/src/notice.js): 배너 개수·글자·설치하기 버튼 */
const notice = (page) =>
  page.evaluate(() => {
    const hosts = document.querySelectorAll('[data-arca-command-notice]');
    const root = hosts[0]?.shadowRoot;
    return { count: hosts.length, text: root?.querySelector('.lines')?.textContent ?? '', install: !!root?.querySelector('.install') };
  });
/** 안내 배너의 버튼을 누른다 @param {'close' | 'never'} which */
const clickNotice = (page, which) =>
  page.evaluate((w) => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command-notice]')?.shadowRoot?.querySelector(`.${w}`))?.click(), which);

async function scenarios(browser) {
  const page = await openPage(browser);
  handleDialogs(page);
  const logs = collectLogs(page);
  const run = async (title, gates, wait) => {
    await page.goto(LIST, { waitUntil: 'domcontentloaded' });
    await setGates(page, gates);
    logs.length = 0;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(wait);
    console.log(`--- ${title}`);
  };
  const names = `(${A.name}·${B.name}|${B.name}·${A.name})`;
  try {
    // 1. 아카커맨드 없음
    await run('아카커맨드 없음', { 'arca-command': 'off' }, 3500);
    const p1 = await paletteNames(page);
    check('아카커맨드가 없으면 / 팔레트가 뜨지 않음', p1.length === 0, p1.join(' '));
    check('클라이언트는 기능을 실행하지 않음', !logs.some((l) => l.includes('기능 실행')), logs.join(' / '));
    const n1 = await notice(page);
    check('안내 배너 하나에 두 스크립트가 한 줄로', n1.count === 1 && new RegExp(`${names}: 아카커맨드`).test(n1.text), JSON.stringify(n1));
    check('안내 배너에 설치하기 버튼', n1.install);
    await clickNotice(page, 'close');
    await sleep(300);
    check('닫기 → 배너가 사라짐', (await notice(page)).count === 0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(3500);
    check('닫기는 그 페이지만: 새로 고치면 다시 뜸', (await notice(page)).count === 1);
    await clickNotice(page, 'never');
    await sleep(300);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(3500);
    check('다시 보지 않기 → 새로 고쳐도 뜨지 않음', (await notice(page)).count === 0);

    // 2. 아카커맨드가 지연 로드 (클라이언트 먼저)
    await run('아카커맨드 3초 늦게', { 'arca-command': 3000 }, 1500);
    check('아카커맨드가 뜨기 전에는 기능 없음', !logs.some((l) => l.includes('기능 실행')));
    await sleep(3500);
    check('이어진 뒤 안내 배너 없음', (await notice(page)).count === 0);
    const p2 = await paletteNames(page);
    check('늦게 뜬 아카커맨드에 두 스크립트가 이어짐', ['/tlist', '/tb', '/settings'].every((n) => p2.includes(n)), p2.join(' '));
    const s2 = await settingsTabs(page);
    check('설정 탭 둘', s2?.tabs.length === 2, JSON.stringify(s2?.tabs));

    // 2-1. 클라이언트가 없음: 설정 화면은 정보 보기만으로 열린다
    await run('클라이언트 없음', { [A.id]: 'off', [B.id]: 'off' }, 2500);
    const s2a = await settingsTabs(page);
    check('스크립트가 없어도 설정 화면은 정보 보기로 열림', s2a?.views?.join(',') === '정보*' && s2a.items.join(',') === '#self', JSON.stringify(s2a));

    // 3. 클라이언트가 지연 로드 (아카커맨드 먼저)
    await run('두 클라이언트 3초 늦게', { [A.id]: 3000, [B.id]: 2000 }, 1000);
    const p3a = await paletteNames(page);
    check('클라이언트가 뜨기 전 팔레트에는 /settings만', p3a.join(' ') === '/settings', p3a.join(' '));

    await sleep(3500);
    const p3 = await paletteNames(page);
    check('늦게 뜬 클라이언트의 명령어가 보임', ['/tlist', '/tb'].every((n) => p3.includes(n)), p3.join(' '));
    const s3 = await settingsTabs(page, B.id);
    check('늦게 떠도 탭은 이름순·고른 탭', s3?.tabs.join(',') === `${A.name},${B.name}*`, JSON.stringify(s3?.tabs));

    // 4. 클라이언트가 하나뿐
    await run('테스트 B만', { [A.id]: 'off' }, 3500);
    const p4 = await paletteNames(page);
    check('테스트 A의 명령어 없음', !p4.includes('/tlist') && p4.includes('/tb') && p4.includes('/settings'), p4.join(' '));
    const s4 = await settingsTabs(page);
    check('설정 탭은 테스트 B 하나', s4?.tabs.join(',') === `${B.name}*`, JSON.stringify(s4?.tabs));

    // 5. 테스트 A만
    await run('테스트 A만', { [B.id]: 'off' }, 3500);
    const s5 = await settingsTabs(page);
    check('설정 탭은 테스트 A 하나', s5?.tabs.join(',') === `${A.name}*`, JSON.stringify(s5?.tabs));

    // 6. 프로토콜 버전이 다른 스크립트가 아카커맨드에 hello (페이지에서 모킹)
    await run('프로토콜 버전이 다른 클라이언트', {}, 3500);
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'hello', c: 'old#1', p: 99, info: { id: 'old', name: '옛스크립트', version: '9.9' } }) })),
    );
    await sleep(800);
    const toast6 = await hostText(page, 'toast');
    check('아카커맨드가 알림으로 안내', !!toast6 && toast6.includes('옛스크립트') && toast6.includes('아카커맨드를 업데이트'), toast6);
    const s6 = await settingsTabs(page);
    check('버전이 다른 스크립트는 탭에 없음', s6?.tabs.length === 2, JSON.stringify(s6?.tabs));
    const i6 = await readInfo(page, 'old');
    check(
      '정보 보기: 버전이 다른 스크립트는 ⚠ 호환성, 보기 전환의 정보에 ⚠ 1',
      !!i6 && i6.items.includes('old') && i6.states[i6.items.indexOf('old')] === '⚠ 호환성' && i6.views.at(-1).includes('⚠ 1'),
      JSON.stringify(i6),
    );
    check(
      '정보 보기: 호환되지 않음 안내와 메시지 프로토콜 버전·어느 쪽을 업데이트할지',
      !!i6 && i6.detail.includes('호환되지 않아') && i6.detail.includes('메시지 프로토콜 버전') && i6.detail.includes('99 ⚠') && i6.detail.includes('아카커맨드를 업데이트'),
      i6?.detail,
    );
    await page.keyboard.press('Escape');
    await sleep(300);
    check('모두 이어지면 안내 배너 없음', (await notice(page)).count === 0);

    // 6-1. 이어졌다가 다시 아카커맨드가 없음: 다시 보지 않기가 풀려 다시 뜬다
    await run('아카커맨드 다시 없음', { 'arca-command': 'off' }, 3500);
    check('한 번 이어지면 다시 보지 않기가 풀림', (await notice(page)).count === 1);

    // 6-2. 아카커맨드가 늦게 뜨면 배너가 사라짐
    await run('아카커맨드 4초 늦게', { 'arca-command': 4000 }, 2800);
    check('늦게 뜨는 동안은 안내 배너', (await notice(page)).count === 1);
    await sleep(2500);
    check('아카커맨드가 뜨면 배너가 사라짐', (await notice(page)).count === 0);

    // 7. 프로토콜 버전이 다른 아카커맨드 (아카커맨드를 끄고 페이지에서 ready를 모킹)
    await run('프로토콜 버전이 다른 아카커맨드', { 'arca-command': 'off' }, 2500);
    const sent = [];
    await page.exposeFunction('__sawHello', (d) => sent.push(d)).catch(() => {});
    await page.evaluate(() => {
      window.addEventListener('arca-command:host', (e) => /** @type {any} */ (window).__sawHello(/** @type {CustomEvent} */ (e).detail));
      window.dispatchEvent(new CustomEvent('arca-command:client', { detail: JSON.stringify({ t: 'ready', h: 'fake', p: 99, info: {} }) }));
    });
    await sleep(800);
    check('클라이언트가 버전 불일치를 알림 (콘솔)', logs.filter((l) => l.includes('프로토콜 버전이 맞지 않습니다')).length === 2, logs.join(' / '));
    check('클라이언트가 hello로 자기 버전을 알림', sent.filter((d) => JSON.parse(d).t === 'hello').length === 2, sent.length);
    check('클라이언트는 기능을 실행하지 않음', !logs.some((l) => l.includes('기능 실행')));
    const n7 = await notice(page);
    check('안내 배너가 버전 불일치로 바뀜 (어느 쪽을 업데이트할지)', n7.count === 1 && n7.text.includes('버전이 맞지 않아') && n7.text.includes('을(를) 업데이트'), n7.text);
  } finally {
    await setGates(page, {}).catch(() => {});
    await releasePage(browser, page);
  }
}

// ── 라이브러리 ──

/** 아카커맨드가 그리는 라이브러리 안내 배너 (command/library-notice.js) */
const libNotice = (page) =>
  page.evaluate(() => {
    const h = document.querySelector('[data-arca-command="library-notice"]');
    const root = h?.shadowRoot;
    return { shown: !!root, text: root?.querySelector('.lines')?.textContent ?? '', install: root?.querySelectorAll('.install').length ?? 0, theme: /** @type {HTMLElement | null} */ (h)?.dataset.theme ?? '' };
  });
/** @param {'close' | 'never'} which */
const clickLibNotice = (page, which) =>
  page.evaluate((w) => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="library-notice"]')?.shadowRoot?.querySelector(`.${w}`))?.click(), which);

/** /tbl을 명령어 팔레트로 실행하고 알림 글자 @param {string} args @param {number} [wait] */
async function tbl(page, args, wait = 900) {
  await paletteRun(page, `tbl ${args}`.trim(), wait);
  return (await hostText(page, 'toast')) ?? '';
}

/**
 * 설정 화면을 그 스크립트로 열어 명령어 보기의 탭·⚠ 줄을 읽고, 라이브러리 보기에서 그 스크립트(lib, 기본은 id)를 눌러 읽는다 (열어 둔다)
 * @param {string} id @param {string} [lib] 라이브러리 보기에서 누를 항목 (스크립트 id 또는 '#missing')
 */
async function openLibraries(page, id, lib = id) {
  await page.evaluate((sid) => window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'openSettings', id: sid, c: 'test#1' }) })), id);
  await sleep(600);
  const command = await readSettings(page);
  const warnRow = await page.evaluate(() => document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('.nav-warn')?.textContent ?? '');
  await clickSettings(page, '[data-view="library"]');
  await sleep(300);
  await clickSettings(page, `[data-lib="${lib}"]`);
  await sleep(400);
  const library = await readSettings(page);
  if (!command || !library) return null;
  return { tabs: command.tabs, warnTabs: command.warnTabs, warnRow, views: library.views, items: library.items, detail: library.detail };
}

/** 테스트 A의 `테스트 라이브러리 제공` 기능을 설정 화면에서 켜거나 끈다 (그 기능의 run signal이 abort되어 제공을 거둔다) */
async function setLibraryFeature(page, on) {
  await page.evaluate((sid) => window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'openSettings', id: sid, c: 'test#1' }) })), A.id);
  await sleep(600);
  await page.evaluate((want) => {
    const root = document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot;
    /** @type {HTMLElement | null} */ (root?.querySelector('[data-id="test-library"]'))?.click();
    const box = /** @type {HTMLInputElement | null} */ (root?.querySelector('input[data-role="enabled"]'));
    if (box && box.checked !== want) box.click();
  }, on);
  await sleep(900);
  await page.keyboard.press('Escape');
  await sleep(300);
}

/** 사이트 localStorage의 디버그 값 (아카커맨드: 숨길 기능, 테스트 A: 제공할 버전) */
async function setLibraryDebug(page, { hide, version } = {}) {
  await page.evaluate(
    (h, v, id) => {
      if (h) localStorage.setItem('arca-command:debug-hide-service', h);
      else localStorage.removeItem('arca-command:debug-hide-service');
      if (v) localStorage.setItem(`arca-command:debug-lib-version:${id}`, v);
      else localStorage.removeItem(`arca-command:debug-lib-version:${id}`);
    },
    hide ?? '',
    version ?? '',
    A.id,
  );
}

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** 파일 끝에 빈 줄을 더했다 되돌려 그 스크립트를 HMR로 다시 띄운다 */
async function touchForHmr(rel, settle = 3500) {
  const file = `${ROOT}${rel}`;
  const before = await readFile(file, 'utf8');
  try {
    await writeFile(file, `${before}\n`);
    await sleep(settle);
  } finally {
    await writeFile(file, before);
  }
  await sleep(settle);
}

async function library(browser) {
  const page = await openPage(browser);
  handleDialogs(page);
  const logs = collectLogs(page);
  const load = async (title, { gates = {}, hide, version, wait = 4500 } = {}) => {
    await page.goto(LIST, { waitUntil: 'domcontentloaded' });
    await setGates(page, gates);
    await setLibraryDebug(page, { hide, version });
    logs.length = 0;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(wait);
    console.log(`--- 라이브러리: ${title}`);
  };
  let featureOff = false;
  try {
    // 1. 기본: 호출·JSON·오류·시간 초과·파일·상태
    await load('기본', { wait: 6000 });
    check('B가 A의 라이브러리를 받아 봄 (onChange)', logs.some((l) => l.includes('calc 상태: ready v1.2.0')), logs.join(' / '));
    check('호출 → 결과', (await tbl(page, '3 4')).includes('tbl: 합 7'), await hostText(page, 'toast'));
    check('JSON 값이 그대로 오가고 호출한 스크립트를 앎', (await tbl(page, 'json')).includes('JSON 같음 (from 아카커맨드 테스트 B)'), await hostText(page, 'toast'));
    check('제공 쪽이 던지면 거절', (await tbl(page, '오류')).includes('오류: calc.fail: 테스트'), await hostText(page, 'toast'));
    const t = await tbl(page, '시간', 2400);
    check('응답이 없으면 시간 초과로 거절', t.includes('오류: 시간 초과 (1500ms)') && t.includes('응답이 없습니다'), t);
    check('시간이 넘으면 제공 쪽 signal도 abort', logs.some((l) => l.includes('calc.hang: 호출한 쪽이 거둠')), logs.join(' / '));
    check('파일(toWire·fromWire)', (await tbl(page, '파일')).includes('파일 image/png 있음'), await hostText(page, 'toast'));
    check('상태·버전', (await tbl(page, '상태')).includes('상태 ready v1.2.0'), await hostText(page, 'toast'));
    check('있을 때는 안내 배너 없음', !(await libNotice(page)).shown);

    // 설정 화면의 라이브러리 보기: B는 필요한 것, A는 제공하는 것과 쓰는 스크립트 (둘 다 명령어 스크립트 그룹)
    const sb = await openLibraries(page, B.id);
    check(
      '설정 라이브러리 보기: B의 필요한 것, ⚠ 없음',
      !!sb && sb.items.includes(B.id) && !sb.items.includes('#missing') && !sb.warnRow && sb.detail.includes('명령어 스크립트') && sb.detail.includes('필요한 것') && sb.detail.includes('arca-command-test/calc') && sb.detail.includes('✓ v1.2.0'),
      JSON.stringify(sb),
    );
    await page.keyboard.press('Escape');
    await sleep(300);
    const sa = await openLibraries(page, A.id);
    check('설정 라이브러리 보기: A의 제공하는 것과 쓰는 스크립트', !!sa && sa.detail.includes('제공하는 것') && sa.detail.includes('v1.2.0') && sa.detail.includes(B.name), JSON.stringify(sa?.detail));
    await page.keyboard.press('Escape');
    await sleep(300);

    // 라이브러리 스크립트(설정 탭 없이 라이브러리만 제공): 명령어 보기의 탭에 없고, 열면 라이브러리 보기로
    await page.evaluate(() => {
      const send = (m) => window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify(m) }));
      send({ t: 'hello', c: 'lib#1', p: 1, info: { id: 'fakelib', name: '모킹 라이브러리', version: '0.1.0' } });
      send({ t: 'provide', c: 'lib#1', k: '1', name: 'fakelib/x', version: '1.0.0', description: '테스트용 서비스' });
    });
    await sleep(400);
    const sl = await settingsTabs(page, 'fakelib');
    check(
      '설정: 라이브러리 스크립트는 라이브러리 보기에만',
      !!sl && sl.views?.join(',') === '명령어,라이브러리*,정보' && sl.tabs.length === 0 && sl.items.includes('fakelib') && sl.detail.includes('라이브러리 스크립트') && sl.detail.includes('fakelib/x') && sl.detail.includes('쓰는 스크립트 없음'),
      JSON.stringify(sl),
    );
    const sc = await settingsTabs(page, A.id);
    check('설정: 명령어 보기의 탭에는 라이브러리 스크립트가 없음', !!sc && !sc.tabs.some((x) => x.startsWith('모킹')), JSON.stringify(sc?.tabs));
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'bye', c: 'lib#1' }) })));
    await sleep(300);

    // 남의 이름 막기: 페이지 스크립트가 모킹한 provide는 받지 않는다
    await page.evaluate(() => {
      const send = (m) => window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify(m) }));
      send({ t: 'hello', c: 'evil#1', p: 1, info: { id: 'evil', name: '가짜', version: '1' } });
      send({ t: 'provide', c: 'evil#1', k: '1', name: 'arca-command-test/calc', version: '9.0.0' });
      send({ t: 'hello', c: 'evil#2', p: 1, info: { id: 'arca-command-test', name: '사칭', version: '1' } });
      send({ t: 'provide', c: 'evil#2', k: '1', name: 'arca-command-test/calc', version: '9.0.0' });
    });
    await sleep(500);
    check('다른 스크립트 id의 이름은 받지 않음', logs.some((l) => l.includes('라이브러리를 받지 않음: 가짜')), logs.join(' / '));
    check('먼저 등록한 스크립트가 있으면 같은 이름을 받지 않음', logs.some((l) => l.includes('라이브러리를 받지 않음: 사칭') && l.includes('이미')), logs.join(' / '));
    check('가로채기 뒤에도 원래 제공 쪽이 답함', (await tbl(page, '1 1')).includes('합 2'), await hostText(page, 'toast'));
    await page.evaluate(() => {
      for (const c of ['evil#1', 'evil#2']) window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'bye', c }) }));
    });

    // 2. 끄면 사라짐: A의 기능을 끄면(signal abort) B는 missing, 다시 켜면 ready
    featureOff = true;
    await setLibraryFeature(page, false);
    check('제공을 거두면 쓰는 쪽은 missing', (await tbl(page, '상태')).includes('상태 missing'), await hostText(page, 'toast'));
    check('없으면 기다리지 않는 호출은 바로 거절', (await tbl(page, '바로 1 2')).includes('제공하는 스크립트가 없습니다'), await hostText(page, 'toast'));
    const gone = await libNotice(page);
    check('사라지면 안내 배너 (설치하기·사이트 테마)', gone.shown && gone.text.includes(`${B.name}: ${A.name}이(가) 있어야`) && gone.install === 1 && ['dark', 'light'].includes(gone.theme), JSON.stringify(gone));
    const sw = await openLibraries(page, B.id, '#missing');
    check(
      '설정: B 탭·보기 전환에 ⚠, 목록 아래 ⚠ 줄, 없는 라이브러리에 설치하기',
      !!sw && sw.warnTabs.join(',') === B.id && sw.warnRow.includes('⚠') && sw.views?.[1]?.includes('⚠ 1') && sw.detail.startsWith('없는 라이브러리') && sw.detail.includes('⚠ 없음') && sw.detail.includes('설치하기') && sw.detail.includes(B.name),
      JSON.stringify(sw),
    );
    await page.keyboard.press('Escape');
    await sleep(300);
    // 기다리는 호출은 다시 켜면 답을 받는다
    await paletteRun(page, 'tbl 5 5', 100);
    await setLibraryFeature(page, true);
    featureOff = false;
    await sleep(800);
    check('다시 제공하면 기다리던 호출이 답을 받음', ((await hostText(page, 'toast')) ?? '').includes('합 10'), await hostText(page, 'toast'));
    check('다시 제공하면 안내 배너가 사라짐', !(await libNotice(page)).shown);

    // 3. HMR: 제공 쪽(A)과 아카커맨드가 다시 떠도 재등록한다
    logs.length = 0;
    await touchForHmr('packages/test-client/src/features/test-library/index.js');
    check('A가 HMR로 다시 뜨면 다시 제공', (await tbl(page, '2 2')).includes('합 4'), `${await hostText(page, 'toast')} / ${logs.join(' / ')}`);
    logs.length = 0;
    await touchForHmr('packages/arca-command-core/src/host.js');
    check('아카커맨드가 HMR로 다시 뜨면 제공·구독을 다시 보냄', logs.some((l) => l.includes('라이브러리 제공: 아카커맨드 테스트')) && logs.some((l) => l.includes('calc 상태: ready')), logs.join(' / '));
    check('아카커맨드 HMR 뒤 호출', (await tbl(page, '3 3')).includes('합 6'), await hostText(page, 'toast'));

    // 4. 제공 쪽 없음: 안내 배너·다시 보지 않기
    await load('A 없음', { gates: { [A.id]: 'off' } });
    const n1 = await libNotice(page);
    check('A가 없으면 3초 뒤 안내 배너', n1.shown && n1.text.includes(`${A.name}이(가) 있어야`), JSON.stringify(n1));
    // 시작 지연 장치로 막은 A는 자기 안내 배너(아카커맨드 필요)를 띄우지만, B는 아카커맨드와 이어졌으므로 그 배너에 없다
    check('B는 클라이언트의 안내 배너(아카커맨드 없음)에 없음', !(await notice(page)).text.includes(B.name), (await notice(page)).text);
    check('A가 없으면 상태 missing', (await tbl(page, '상태')).includes('상태 missing'), await hostText(page, 'toast'));
    await clickLibNotice(page, 'never');
    await sleep(300);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(4500);
    check('다시 보지 않기 → 새로 고쳐도 뜨지 않음', !(await libNotice(page)).shown);

    // 5. 지연 로드: 호출은 기다렸다 답을 받고, 배너는 뜨지 않으며, 다시 보지 않기가 풀린다
    await load('A 2초 늦게', { gates: { [A.id]: 2000 }, wait: 600 });
    const late = await tbl(page, '4 4', 3500);
    check('늦게 뜬 제공 쪽을 기다렸다 답을 받음', late.includes('합 8'), late);
    check('늦게 떠도 안내 배너 없음', !(await libNotice(page)).shown);
    await load('A 없음 (다시 보지 않기 풀림)', { gates: { [A.id]: 'off' } });
    check('한 번 쓸 수 있게 되면 다시 보지 않기가 풀림', (await libNotice(page)).shown);

    // 6. 버전 불일치
    await load('A가 2.0.0을 제공', { version: '2.0.0' });
    check('major가 다르면 version', (await tbl(page, '상태')).includes('상태 version v2.0.0'), await hostText(page, 'toast'));
    check('버전이 맞지 않으면 호출은 바로 거절', (await tbl(page, '1 2')).includes('버전이 맞지 않습니다'), await hostText(page, 'toast'));
    const v1 = await libNotice(page);
    check('안내 배너: 쓰는 쪽을 업데이트', v1.shown && v1.text.includes(`${B.name}을(를) 업데이트`), v1.text);
    await load('A가 0.9.0을 제공', { version: '0.9.0' });
    const v2 = await libNotice(page);
    check('안내 배너: 제공 쪽을 업데이트 (업데이트하기)', v2.shown && v2.text.includes('v1.0.0 이상으로 업데이트') && v2.text.includes('업데이트하기'), v2.text);

    // 7. 옛 아카커맨드 모킹 (ready의 services에 provide가 없음)
    await load('옛 아카커맨드', { hide: 'provide' });
    check('옛 아카커맨드면 unsupported', (await tbl(page, '상태')).includes('상태 unsupported'), await hostText(page, 'toast'));
    check('옛 아카커맨드면 호출은 업데이트 안내로 거절', (await tbl(page, '1 2')).includes('아카커맨드를 업데이트해야'), await hostText(page, 'toast'));
    const warned = logs.filter((l) => l.includes('아카커맨드를 업데이트해야 쓸 수 있는 기능입니다 (provide)'));
    // 페이지가 뜨는 동안의 console.error는 개발 서버의 @vite/client가 한 번 더 찍기도 한다 (같은 호출 자리)
    check('제공 쪽은 아카커맨드 업데이트를 알림 (콘솔)', warned.length >= 1 && warned.length <= 2, warned.join(' / ') || logs.filter((l) => !l.includes('기능 실행')).join(' / '));
    const old = await notice(page);
    check('클라이언트의 안내 배너: 아카커맨드를 업데이트', old.count === 1 && old.text.includes(`${B.name}: 아카커맨드와 버전이 맞지 않아`) && old.text.includes('아카커맨드을(를) 업데이트'), old.text);
    check('옛 아카커맨드는 라이브러리 배너를 그리지 않음', !(await libNotice(page)).shown);
    const p7 = await paletteNames(page);
    check('옛 아카커맨드여도 명령어는 그대로', ['/tlist', '/tb', '/tbl'].every((n) => p7.includes(n)), p7.join(' '));

    const errs = logs.filter((l) => /오류|error/i.test(l) && !l.includes('(provide)'));
    check('라이브러리 테스트 중 스크립트 오류 로그 없음', errs.length === 0, errs.join(' / '));
  } finally {
    if (featureOff) await setLibraryFeature(page, true).catch(() => {});
    await setGates(page, {}).catch(() => {});
    await setLibraryDebug(page, {}).catch(() => {});
    await releasePage(browser, page);
  }
}

await withBrowser(async (browser) => {
  const finder = await openPage(browser);
  LIST = await findTestChannel(finder);
  console.log(`테스트 채널: ${LIST}`);
  await releasePage(browser, finder);
  if (what === 'basic' || what === 'all') await basic(browser);
  if (what === 'scenarios' || what === 'all') await scenarios(browser);
  if (what === 'library' || what === 'all') await library(browser);
});
console.log(fails ? `실패 ${fails}` : '모두 통과');
process.exitCode = fails ? 1 : 0;
