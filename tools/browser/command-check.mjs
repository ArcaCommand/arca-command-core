// 아카커맨드를 실제 페이지에서 테스트한다. 다른 저장소 없이 이 저장소의 테스트 클라이언트(packages/test-client)로 한다.
// 판단·프로토콜·브리지는 유닛 테스트(`pnpm test`)가 맡고, 여기서는 사이트·Tampermonkey·화면에 닿는 것만 본다.
//   node tools/browser/command-check.mjs [--firefox] [smoke|basic|scenarios|library|all]
//   smoke(기본): 평소에 돌리는 묶음. 두 스크립트가 샌드박스를 넘어 이어지는지(팔레트·라이브러리 호출), 설정 화면, 기능의 화면과 테마,
//          글쓰기 본문(목록·그리드·후보 이미지·target·insertHtml·업로드), 댓글창, 아카커맨드 없음 안내 배너
//   basic: smoke에 더해 정보 보기·새 버전 확인(GitHub), 공통 설정의 값·동작 버튼, 스크립트 드롭다운 키, 팔레트 별명,
//          본문의 옵션·힌트·Ctrl+Enter·두 번째 단계·늦은 데이터(refresh)·결과 값(write·remove·open·Promise)
//   scenarios: 아카커맨드 없음(안내 배너·닫기·다시 보지 않기)·지연 로드, 클라이언트 없음(정보 보기만),
//          프로토콜 버전이 다른 스크립트(알림·정보 보기)·아카커맨드(안내 배너)
//   library: 설정 화면의 라이브러리 보기·라이브러리 스크립트, 끄면 안내 배너와 ⚠, 실제 HMR 재등록,
//          제공 쪽 없음·늦게·버전 불일치·옛 아카커맨드의 안내 배너
//   all = basic + scenarios + library (main에 머지하기 전에)
// 테스트용 개발 서버(`pnpm dev:test`)의 스크립트를 설치(`browser:install`)해 두고 쓴다. 테스트 채널은 아카라이브 메인 페이지에서 처음 보이는 채널이다.
// 고정 시간을 기다리지 않고 조건(로그·DOM)이 맞을 때까지 기다린다(until). 안내 배너가 "뜨지 않음"을 볼 때만 배너의 대기 시간만큼 기다린다.
// scenarios·library는 디버그 빌드의 시작 지연 장치(platform/debug-gate.js, localStorage `arca-command:debug-start:<id>`)로 뜨는 순서를 바꾼다.
// 사이트에 남는 동작은 하지 않는다 (글·댓글 등록 없음, 쓴 본문·댓글은 비운다. withBrowser가 쓰기 요청도 막는다: /tupload는 "올리지 못함"이 맞다).
// 브라우저는 닫지 않는다. 닫을지는 턴이 끝날 때 정한다.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { articleLinkSelector, devPorts, findTestChannel, handleDialogs, ignoreBrokenPipe, openPage, pickBrowser, releasePage, scriptLogPrefix } from './profiles.mjs';

ignoreBrokenPipe();
const { mod, rest } = await pickBrowser();
const { withBrowser } = mod;
const what = rest[0] ?? 'smoke';
const SUITES = ['smoke', 'basic', 'scenarios', 'library', 'all'];
if (!SUITES.includes(what)) throw new Error(`묶음은 ${SUITES.join('·')} 중 하나다: ${what}`);

/** 테스트 클라이언트 두 판 (packages/test-client/src/variant.js) */
const A = { id: 'arca-command-test', name: '아카커맨드 테스트' };
const B = { id: 'arca-command-test-b', name: '아카커맨드 테스트 B' };
const IDS = ['arca-command', A.id, B.id];

/** 안내 배너가 뜨기 전에 기다리는 시간 (arca-command-client notice.js의 waitMs, command/library-notice.js의 WAIT_MS) */
const CLIENT_NOTICE_MS = 2000;
const LIBRARY_NOTICE_MS = 3000;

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

/**
 * fn()이 참이 될 때까지 기다린다. 시간이 넘으면 마지막 값을 돌려준다 (check가 실패로 본다)
 * @template T @param {() => Promise<T> | T} fn @param {{ timeout?: number, every?: number }} [opts] @returns {Promise<T>}
 */
async function until(fn, { timeout = 5000, every = 100 } = {}) {
  const end = Date.now() + timeout;
  let v = await fn();
  while (!v && Date.now() < end) {
    await sleep(every);
    v = await fn();
  }
  return v;
}

/** fn()의 값이 quiet ms 동안 바뀌지 않을 때까지 기다린다 (늦게 오는 후보·리렌더) @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
async function settled(fn, { quiet = 250, timeout = 2500 } = {}) {
  const end = Date.now() + timeout;
  let last = JSON.stringify(await fn());
  let since = Date.now();
  while (Date.now() < end) {
    await sleep(80);
    const now = JSON.stringify(await fn());
    if (now !== last) {
      last = now;
      since = Date.now();
    } else if (Date.now() - since >= quiet) break;
  }
  return fn();
}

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
/** 명령어 팔레트가 열려 있는지와 그 글자 (null: 닫힘) */
const paletteState = (page) =>
  page.evaluate(() => {
    const p = document.querySelector('[data-arca-command="command-palette"]')?.shadowRoot?.querySelector('.palette');
    return p && !p.hidden ? p.textContent.replace(/\s+/g, ' ').trim() : null;
  });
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
/** 피커가 cond를 채울 때까지 기다려 읽는다 */
const pickerUntil = (page, cond, timeout = 3000) => until(async () => {
  const p = await picker(page);
  return cond(p) ? p : null;
}, { timeout }).then(async (p) => p ?? picker(page));

/** 토스트 글자를 비운다 (같은 글자가 다시 와도 새로 온 것을 알 수 있게) */
const clearToast = (page) =>
  page.evaluate(() => {
    const box = document.querySelector('[data-arca-command="toast"]')?.shadowRoot?.querySelector('.toast');
    if (box) box.textContent = '';
  });
/** action 뒤에 새로 뜬 토스트 글자 (cond가 있으면 그것을 채울 때까지) */
async function toastAfter(page, action, { timeout = 4000, cond = (t) => !!t } = {}) {
  await clearToast(page);
  await action();
  return (await until(async () => {
    const t = await hostText(page, 'toast');
    return cond(t ?? '') ? t : null;
  }, { timeout })) ?? (await hostText(page, 'toast')) ?? '';
}

/** 명령어 팔레트를 열어 명령어 이름 목록 (팔레트가 뜨지 않으면 timeout 뒤 빈 목록) */
async function paletteNames(page, timeout = 2000) {
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('/');
  const opened = await until(() => paletteState(page), { timeout });
  const names = opened ? (await settled(() => options(page, 'command-palette'))) ?? [] : [];
  if (opened) {
    await page.keyboard.press('Escape');
    await until(async () => (await paletteState(page)) === null, { timeout: 1000 });
  }
  return names.map((n) => (n.match(/^\/[a-z]+/) ?? [n])[0]);
}

/** 명령어 팔레트에 글자를 치고, 후보가 자리 잡으면 Enter (팔레트는 실행 뒤 닫힌다) */
async function paletteRun(page, text) {
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('/');
  await until(() => paletteState(page), { timeout: 2000 });
  await page.keyboard.type(text);
  await settled(() => paletteState(page));
  await page.keyboard.press('Enter');
}
/** 팔레트로 실행하고 새로 뜬 토스트 글자 */
const runForToast = (page, text, opts) => toastAfter(page, () => paletteRun(page, text), opts);

/** 설정 화면 메시지 (클라이언트의 openSettings와 같다) */
const openSettingsMsg = (page, id) =>
  page.evaluate((sid) => window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'openSettings', id: sid, c: 'test#1' }) })), id ?? null);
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
/** 설정 화면을 열고(그 스크립트 탭) 그려질 때까지 기다린다. 닫지 않는다 */
async function openSettings(page, id) {
  await openSettingsMsg(page, id);
  await until(() => readSettings(page), { timeout: 3000 });
  return settled(() => readSettings(page));
}
/** 열린 설정 화면을 Esc로 닫는다 */
async function closeSettings(page) {
  await page.keyboard.press('Escape');
  await until(async () => (await readSettings(page)) === null, { timeout: 1500 });
}
/** 설정 화면을 열어 읽고 닫는다 */
async function settingsTabs(page, id) {
  const r = await openSettings(page, id);
  await closeSettings(page);
  return r;
}
/** 열린 설정 화면에서 누른다 (보기 전환·항목 등) @param {string} selector */
const clickSettings = (page, selector) =>
  page.evaluate((sel) => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector(sel))?.click(), selector);
/** 누르고 다시 그려질 때까지 기다려 읽는다 */
async function clickAndRead(page, selector) {
  await clickSettings(page, selector);
  return settled(() => readSettings(page));
}
/** 설정 화면을 열어 정보 보기로 옮기고(id가 있으면 그 스크립트를 골라) 읽는다. 닫지 않는다 */
async function readInfo(page, id) {
  await openSettings(page);
  let r = await clickAndRead(page, '[data-view="info"]');
  if (id) r = await clickAndRead(page, `[data-info="${id}"]`);
  return r;
}

/** 스크립트 로그를 모은다 (클라이언트의 console.error는 `[<이름>]`으로 시작한다) */
function collectLogs(page) {
  const logs = [];
  page.on('console', (m) => {
    const t = m.text();
    if (scriptLogPrefix(t) || /\[아카커맨드 테스트( B)?\]/.test(t)) logs.push(t);
  });
  return logs;
}
/** from 번째 뒤의 로그 중 re에 맞는 것의 수 */
const countLogs = (logs, from, re) => logs.slice(from).filter((l) => re.test(l)).length;

/**
 * 아카커맨드가 그 스크립트들과 이어지고(호스트 로그 `스크립트 연결: <이름> <버전>`) 등록을 마칠 때까지 기다린다
 * @param {string[]} logs @param {number} from 페이지를 열기 전의 logs.length @param {{ name: string }[]} scripts
 */
async function waitConnected(logs, from, scripts = [A, B], timeout = 15000) {
  const ok = await until(() => scripts.every((s) => countLogs(logs, from, new RegExp(`스크립트 연결: ${s.name} \\d`)) > 0), { timeout });
  // 이어진 뒤 기능 실행·등록 메시지가 이어서 온다
  await sleep(400);
  return ok;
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
/** 본문이 cond를 채울 때까지 기다려 읽는다 */
const bodyUntil = (page, cond, timeout = 3000) => until(async () => {
  const h = await bodyHtml(page);
  return cond(h) ? h : null;
}, { timeout }).then(async (h) => h ?? bodyHtml(page));
/** 피커가 열린 채 Esc로 닫는다 */
async function closePicker(page) {
  await page.keyboard.press('Escape');
  await until(async () => !(await picker(page)).open, { timeout: 1500 });
}

/** @param {boolean} full false면 smoke (사이트·샌드박스·화면에 닿는 것만) */
async function basic(browser, full) {
  const page = await openPage(browser);
  handleDialogs(page);
  const logs = collectLogs(page);
  try {
    // --- 글 목록: 명령어 팔레트·설정 화면
    let from = logs.length;
    await page.goto(LIST, { waitUntil: 'domcontentloaded' });
    await setGates(page, {});
    check('세 스크립트가 이어짐', await waitConnected(logs, from), logs.join(' / '));
    const names = await paletteNames(page);
    check('명령어 팔레트: 두 스크립트의 명령어와 /settings', ['/settings', '/tlist', '/thost', '/tpanel', '/tb', '/tbl'].every((n) => names.includes(n)), names.join(' '));
    check('명령어 팔레트: 팔레트에서 못 쓰는 명령어는 없음', !names.includes('/tgrid') && !names.includes('/ttarget'), names.join(' '));

    const st = await runForToast(page, 'thost 상태');
    check('팔레트 /thost 상태 → 연결·페이지·호스트 서비스', st.includes('ready · list') && st.includes('upload'), st);
    const sum = await runForToast(page, 'tbl 3 4');
    check('라이브러리: B가 A의 함수를 아카커맨드를 거쳐 호출', sum.includes('tbl: 합 7'), sum);
    if (full) {
      const fruit = await runForToast(page, 'tlist 바나');
      check('팔레트 /tlist 바나 → 고른 후보로 run', fruit.includes('tlist: 바나나'), fruit);
      const alias = await runForToast(page, '테스트목록 키');
      check('별명 /테스트목록', alias.includes('tlist: 키위'), alias);
    }

    const s = await settingsTabs(page, A.id);
    check('설정 탭은 이름순, 테스트로 열면 그 탭', s?.tabs.join(',') === `${A.name}*,${B.name}`, JSON.stringify(s?.tabs));
    check(
      '설정 목록: 맨 위 공통 설정, 구분선 아래 기능 (의존 모듈은 항목이 아님)',
      !!s && s.items[0] === '#common' && s.dividers === 1 && ['list-command', 'grid-command', 'host-command'].every((id) => s.items.includes(id)) && !s.items.includes('test-module'),
      JSON.stringify(s?.items),
    );
    check('보기 전환: 명령어 | 라이브러리 | 정보 (A가 라이브러리를 제공)', s?.views?.join(',') === '명령어*,라이브러리,정보', JSON.stringify(s?.views));

    if (full) {
      // 정보 보기: 아카커맨드 자신과 이어진 스크립트의 버전, 버전 정보 복사, 새 버전 확인, 그 스크립트의 설정으로
      const info = await readInfo(page);
      check(
        '정보 보기: 아카커맨드·이어진 스크립트 목록, 버전·메시지 프로토콜 버전, 버전 정보 복사',
        !!info && info.items[0] === '#self' && info.items.slice(1).sort().join(',') === [A.id, B.id].sort().join(',') &&
          info.detail.startsWith('아카커맨드') && info.detail.includes('메시지 프로토콜 버전') && /(디버그|배포) 빌드/.test(info.detail) && info.detail.includes('릴리스 노트') && info.copy,
        JSON.stringify(info),
      );
      await clickSettings(page, '[data-update-check]');
      const upd = await until(async () => {
        const r = await readSettings(page);
        return r && /최신 버전 \(v[\d.]+\)|새 버전 v[\d.]+/.test(r.detail) ? r : null;
      }, { timeout: 10000 });
      check('정보 보기: 새 버전 확인 (GitHub 최신 Release와 견줌)', !!upd, upd?.detail ?? (await readSettings(page))?.detail);
      const infoA = await clickAndRead(page, `[data-info="${A.id}"]`);
      check('정보 보기: 스크립트를 고르면 버전·✓ 호환·명령어 수', !!infoA && infoA.detail.startsWith(A.name) && infoA.detail.includes('✓ 호환') && /명령어\s*\d+개/.test(infoA.detail), infoA?.detail);
      const backA = await clickAndRead(page, `[data-info-open="${A.id}"]`);
      check('정보 보기: 명령어 설정 보기 → 명령어 보기의 그 스크립트', backA?.views?.[0] === '명령어*' && backA.tabs[0] === `${A.name}*` && !backA.copy, JSON.stringify(backA));
      await closeSettings(page);

      // 공통 설정: 의존 모듈이 섹션으로 보이고, 세부 설정·기본값·동작 버튼이 스크립트의 함수를 호출한다
      await openSettings(page, A.id);
      const common = await clickAndRead(page, '[data-id="#common"]');
      check('공통 설정: 의존 모듈의 이름·설명이 섹션으로, 사용 스위치 없음', !!common && common.detail.startsWith('공통 설정') && common.detail.includes('테스트 모듈') && !common.detail.includes('사용'), common?.detail);
      const resetDisabled = () =>
        page.evaluate(() => /** @type {HTMLButtonElement | null} */ (document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('[data-reset="#common"]'))?.disabled);
      await clickSettings(page, 'input[data-owner="test-module"][data-option="note"]');
      const changed = await until(async () => (await resetDisabled()) === false);
      await clickSettings(page, '[data-reset="#common"]');
      const restored = await until(async () => (await resetDisabled()) === true);
      check('공통 설정: 값을 바꾸면 기본값 버튼이 켜지고, 누르면 되돌아감', changed && restored, `${changed} → ${restored}`);
      const readNote = () => page.evaluate(() => document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('.note')?.textContent ?? null);
      const idleNote = await readNote();
      check('아래 줄 안내는 동작 버튼을 누르기 전에는 비어 있음', idleNote === '', JSON.stringify(idleNote));
      await clickSettings(page, 'button.action[data-owner="test-module"][data-action="ping"]');
      const note = (await until(async () => ((await readNote()) ?? '').includes('응답했습니다') && readNote())) || ((await readNote()) ?? '');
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
      const pickerWhen = async (cond) => (await until(async () => {
        const p = await scriptPicker();
        return cond(p) ? p : null;
      }, { timeout: 1500 })) ?? scriptPicker();
      await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('.picker-button'))?.focus());
      await page.keyboard.press('ArrowDown');
      const p1 = await pickerWhen((p) => p.open);
      check('드롭다운: ↓로 열면 지금 스크립트를 강조하고 화면 안에', p1.open && p1.inView && p1.active === A.id, JSON.stringify(p1));
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      const p2 = await pickerWhen((p) => !p.open && p.current === B.id);
      check('드롭다운: ↓·Enter로 다음 스크립트를 고르면 닫히고 포커스는 버튼', !p2.open && p2.current === B.id && p2.focused, JSON.stringify(p2));
      await page.keyboard.press('Enter');
      await page.keyboard.press('1');
      const p3 = await pickerWhen((p) => !p.open && p.current === A.id);
      check('드롭다운: Enter로 열고 숫자 1로 첫 스크립트', !p3.open && p3.current === A.id, JSON.stringify(p3));
      await page.keyboard.press('Space');
      await pickerWhen((p) => p.open);
      await page.keyboard.press('Escape');
      const p4 = await pickerWhen((p) => !p.open);
      check('드롭다운: Esc는 드롭다운만 닫고 설정 화면은 그대로', !p4.open && p4.dialog && p4.focused, JSON.stringify(p4));
      await closeSettings(page);
      await openSettings(page, A.id);
      const reopenedNote = await readNote();
      check('설정 화면을 닫았다 열면 동작 버튼 결과 안내가 지워짐', reopenedNote === '', JSON.stringify(reopenedNote));
      await closeSettings(page);

      const tb = await runForToast(page, 'tb');
      check('팔레트 /tb (두 번째 스크립트)', tb.includes('tb: 실행'), tb);
      await paletteRun(page, 'thost 설정');
      const s2 = await until(() => readSettings(page), { timeout: 3000 });
      check('/thost 설정 → 이 스크립트의 탭으로 설정 화면', !!s2?.tabs.includes(`${A.name}*`), JSON.stringify(s2?.tabs));
      await closeSettings(page);
    }

    // 기능의 화면: 사이트 테마로 열고, 열린 동안 테마를 따라간다
    await paletteRun(page, 'tpanel');
    const panel = await until(() => page.evaluate(() => {
      const h = document.querySelector('[data-arca-command="test-panel"]');
      const dark = document.documentElement.classList.contains('theme-dark');
      return h?.shadowRoot?.textContent?.includes('ready') ? { theme: /** @type {HTMLElement} */ (h).dataset.theme, dark } : null;
    }), { timeout: 3000 });
    check('팔레트 /tpanel → 기능의 화면 (사이트 테마·호스트 속성)', !!panel && panel.theme === (panel.dark ? 'dark' : 'light'), JSON.stringify(panel));
    const flipped = await page.evaluate(async () => {
      const html = document.documentElement;
      const dark = html.classList.contains('theme-dark');
      const want = dark ? 'light' : 'dark';
      html.classList.toggle('theme-dark', !dark);
      html.classList.toggle('theme-light', dark);
      const host = () => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="test-panel"]'));
      const end = Date.now() + 3000;
      while (host()?.dataset.theme !== want && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
      const theme = host()?.dataset.theme;
      html.classList.toggle('theme-dark', dark);
      html.classList.toggle('theme-light', !dark);
      return { before: dark ? 'dark' : 'light', after: theme };
    });
    check('열린 화면이 사이트 테마를 따라감', flipped.after !== flipped.before, JSON.stringify(flipped));
    await page.keyboard.press('Escape');
    check('Esc → 화면 닫힘', await until(async () => !(await page.$('[data-arca-command="test-panel"]')), { timeout: 1500 }));

    // --- 글쓰기 본문
    from = logs.length;
    await page.goto(`${LIST}/write`, { waitUntil: 'domcontentloaded' });
    const hasEditor = await until(() => page.$('.fr-element'), { timeout: 10000 });
    check('글쓰기 화면 본문 에디터', !!hasEditor, page.url());
    await waitConnected(logs, from);
    if (hasEditor) {
      // 사용자처럼 본문을 눌러 커서를 둔다 (page.focus만 하면 갓 연 에디터의 커서가 <p> 밖에 있다)
      await page.click('.fr-element');
      await clearBody(page);

      // 후보 목록·고르면 HTML로
      await page.keyboard.type('/tlist 사');
      const p1 = await pickerUntil(page, (p) => p.items.some((o) => o.includes('사과')));
      check('/tlist 사 → 목록에 사과', p1.layout === 'list' && p1.items.some((o) => o.includes('사과')), p1.items.join(' | '));
      await page.keyboard.press('Enter');
      const h1 = await bodyUntil(page, (h) => h.includes('data-test="tlist">사과 apple'));
      check('고르면 본문에 HTML (write.html)', h1.includes('data-test="tlist">사과 apple'), h1.slice(0, 200));

      if (full) {
        // 옵션: -u(값 없음)·-n 1(값)이 suggest까지 간다
        await page.keyboard.type(' /tlist -u -n 1 바');
        const p2 = await pickerUntil(page, (p) => p.items.length === 1);
        check('/tlist -u -n 1 바 → 후보 하나', p2.items.length === 1, p2.items.join(' | '));
        await closePicker(page);

        // 잘못 쓴 값 → 후보 대신 힌트
        await page.keyboard.type(' /tlist -n x 사');
        const p3 = await pickerUntil(page, (p) => p.text.includes('-n에는'));
        check('/tlist -n x 사 → 후보 대신 힌트(hint)', p3.text.includes('-n에는'), p3.text);
        await closePicker(page);

        // Ctrl+Enter: 목록을 둔 채 알림만
        await page.keyboard.type(' /tlist 키');
        await pickerUntil(page, (p) => p.items.some((o) => o.includes('키위')));
        const ce = await toastAfter(page, async () => {
          await page.keyboard.down('Control');
          await page.keyboard.press('Enter');
          await page.keyboard.up('Control');
        });
        check('Ctrl+Enter → 알림, 목록은 열린 채', ce.includes('키위 (Ctrl+Enter)') && (await picker(page)).open, ce);
        await closePicker(page);
      }
      await clearBody(page);

      // 그리드: 그룹·이미지 (full: 검색·두 번째 단계)
      await page.keyboard.type('/tgrid');
      await pickerUntil(page, (p) => p.open);
      await page.keyboard.press('Enter');
      const g1 = await pickerUntil(page, (p) => p.layout === 'grid' && p.items.length === 8 && p.canvases > 0);
      check('/tgrid Enter → 그리드와 그룹', g1.layout === 'grid' && g1.items.length === 8 && ['빨강', '노랑'].every((x) => g1.text.includes(x)), `${g1.layout} ${g1.items.length}`);
      check('후보 이미지(picture) → canvas', g1.canvases > 0, g1.canvases);
      if (full) {
        await page.keyboard.type('사과');
        await pickerUntil(page, (p) => p.items.length > 0 && p.items.length < 8);
        await page.keyboard.press('Enter');
        const g2 = await pickerUntil(page, (p) => p.layout === 'list' && p.items.some((o) => o.includes('풋사과')));
        check('두 번째 단계(options) → 품종 목록', g2.layout === 'list' && g2.items.some((o) => o.includes('풋사과')), g2.items.join(' | '));
        await page.keyboard.press('Enter');
        const h2 = await bodyUntil(page, (h) => h.includes('사과 풋사과'));
        check('두 번째 단계에서 고른 것이 들어감', h2.includes('사과 풋사과'), h2.slice(0, 200));

        // 늦은 데이터: 힌트 → refresh() → 목록
        await page.keyboard.type(' /tasync');
        await pickerUntil(page, (p) => p.open);
        await page.keyboard.press('Enter');
        const a1 = await pickerUntil(page, (p) => p.text.includes('불러오는 중'), 1500);
        check('/tasync → 처음에는 불러오는 중', a1.text.includes('불러오는 중'), a1.text);
        const a2 = await pickerUntil(page, (p) => p.items.some((o) => o.includes('늦은 하나')), 4000);
        check('데이터가 오면 refresh()로 목록 (Promise 후보)', a2.items.some((o) => o.includes('늦은 하나')), a2.items.join(' | '));
        await page.keyboard.press('Enter');
        check('늦은 후보를 고르면 들어감', (await bodyUntil(page, (h) => h.includes('tasync 하나'))).includes('tasync 하나'));
        await clearBody(page);

        // 결과 값
        await page.keyboard.type('/tresult');
        await pickerUntil(page, (p) => p.open);
        await page.keyboard.press('Enter');
        const r1 = await pickerUntil(page, (p) => p.items.length === 5);
        check('/tresult Enter → 목록(enter: list)', r1.items.length === 5, r1.items.join(' | '));
        await page.keyboard.press('Enter');
        check('write → 바꿔 씀', (await bodyUntil(page, (h) => h.includes('data-test="tresult"'))).includes('data-test="tresult"'));
        const typeAndEnter = async (text) => {
          await page.keyboard.type(text);
          await settled(() => picker(page));
          await page.keyboard.press('Enter');
        };
        await typeAndEnter(' /tresult 지우기');
        const h3 = await bodyUntil(page, (h) => !h.includes('/tresult'));
        check('remove → 명령어 글자 지움', !h3.includes('/tresult'), h3.slice(0, 200));
        await typeAndEnter(' /tresult 늦게');
        check('Promise → 늦게 바꿔 씀', (await bodyUntil(page, (h) => h.includes('data-test="tresult-later"'))).includes('data-test="tresult-later"'));
        await typeAndEnter(' /tresult 그리드');
        check('open: grid → 그리드로', (await pickerUntil(page, (p) => p.layout === 'grid')).layout === 'grid');
      }
      // Esc로 닫은 그리드는 명령어 글자를 남긴다
      await closePicker(page);
      await clearBody(page);

      // 입력 필드 직접 다루기·두 번째 스크립트
      await page.keyboard.type('/ttarget');
      await pickerUntil(page, (p) => p.open);
      await page.keyboard.press('Enter');
      const t1 = await bodyUntil(page, (h) => h.includes('data-test="ttarget"') && !h.includes('/ttarget'));
      check('/ttarget → target().remove + insertHtml', t1.includes('data-test="ttarget"') && !t1.includes('/ttarget'), t1.slice(0, 200));
      await page.keyboard.type(' /tb');
      await pickerUntil(page, (p) => p.open);
      await page.keyboard.press('Enter');
      check('/tb (두 번째 스크립트) → 본문에', (await bodyUntil(page, (h) => h.includes('data-test="tb"'))).includes('data-test="tb"'));

      // 이미지 업로드 (테스트 브라우저는 아카라이브 쓰기 요청을 막으므로 "올리지 못함"까지 온다)
      await page.keyboard.type(' /tupload');
      await pickerUntil(page, (p) => p.open);
      const up = await toastAfter(page, () => page.keyboard.press('Enter'), { timeout: 8000, cond: (t) => /tupload: (올림|올리지 못함)/.test(t) });
      check('/tupload → upload 호출·결과 알림', /tupload: (올림|올리지 못함)/.test(up), up);

      await page.$eval('.fr-element', (e) => (e.innerHTML = '<p><br></p>'));
    }

    // --- 글 보기 댓글창
    await page.goto(LIST, { waitUntil: 'domcontentloaded' });
    const href = await until(() => page.$eval(articleLinkSelector(LIST), (a) => /** @type {HTMLAnchorElement} */ (a).href).catch(() => null), { timeout: 8000 });
    if (href) {
      from = logs.length;
      await page.goto(href, { waitUntil: 'domcontentloaded' });
      await waitConnected(logs, from);
      const box = await until(() => page.$('textarea.reply-form-textarea'), { timeout: 3000 });
      if (box) {
        await page.focus('textarea.reply-form-textarea');
        await page.keyboard.type('/tlist 사');
        const c1 = await pickerUntil(page, (p) => p.items.some((o) => o.includes('사과')));
        check('댓글창 /tlist 사 → 목록', c1.items.some((o) => o.includes('사과')), c1.items.join(' | '));
        const value = () => page.$eval('textarea.reply-form-textarea', (t) => /** @type {HTMLTextAreaElement} */ (t).value).catch(() => '');
        // 목록이 열려 있을 때만 Enter를 누른다 (닫혀 있으면 Enter가 사이트로 가 댓글 등록을 시도한다)
        if (c1.open) await page.keyboard.press('Enter');
        const v1 = (await until(async () => ((await value()).includes('사과 apple') ? value() : null), { timeout: 2000 })) ?? (await value());
        check('댓글창에서는 글자로 (write.text)', v1.includes('사과 apple') && !v1.includes('<b'), v1);
        await page.keyboard.type('/ttarget');
        if ((await pickerUntil(page, (p) => p.open)).open) await page.keyboard.press('Enter');
        const v2 = (await until(async () => ((await value()).includes('ttarget 넣음') ? value() : null), { timeout: 2000 })) ?? (await value());
        check('댓글창 /ttarget → 그 자리에 글자', v2.includes('ttarget 넣음') && !v2.includes('/ttarget'), v2);
        // 쓴 글자를 지운다 (등록하지 않는다)
        await page.$eval('textarea.reply-form-textarea', (t) => {
          /** @type {HTMLTextAreaElement} */ (t).value = '';
          /** @type {HTMLTextAreaElement} */ (t).blur();
        }).catch(() => {});
      } else console.log('(댓글창 없음: 로그인하지 않았거나 댓글을 막은 글)');
    }

    // smoke: 아카커맨드가 없으면 클라이언트가 안내 배너를 띄운다 (scenarios에 자세히)
    if (!full) {
      await page.goto(LIST, { waitUntil: 'domcontentloaded' });
      await setGates(page, { 'arca-command': 'off' });
      await page.reload({ waitUntil: 'domcontentloaded' });
      const n = await until(async () => {
        const x = await notice(page);
        return x.count ? x : null;
      }, { timeout: CLIENT_NOTICE_MS + 6000 });
      check('아카커맨드가 없으면 안내 배너 하나에 두 스크립트', !!n && n.count === 1 && n.text.includes(A.name) && n.text.includes(B.name), JSON.stringify(n));
      await setGates(page, {});
    }

    // /tupload의 "올리지 못함"은 테스트 브라우저가 막아서 생기는 기대한 결과다
    const errs = logs.filter((l) => /오류|error/i.test(l) && !l.includes('tupload: 올리지 못함'));
    check('스크립트 오류 로그 없음', errs.length === 0, errs.join(' / '));
  } finally {
    await setGates(page, {}).catch(() => {});
    await releasePage(browser, page);
  }
}

/** 아카커맨드가 없을 때의 안내 배너 (arca-command-client/src/notice.js): 배너 개수·글자·설치하기 버튼 */
const notice = (page) =>
  page.evaluate(() => {
    const hosts = document.querySelectorAll('[data-arca-command-notice]');
    const root = hosts[0]?.shadowRoot;
    return { count: hosts.length, text: root?.querySelector('.lines')?.textContent ?? '', install: !!root?.querySelector('.install') };
  });
/** 안내 배너의 버튼을 누른다 @param {'close' | 'never'} which */
const clickNotice = (page, which) =>
  page.evaluate((w) => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command-notice]')?.shadowRoot?.querySelector(`.${w}`))?.click(), which);
/** 안내 배너 수가 n이 될 때까지 (뜨는 것은 대기 시간이 지나야 하므로 넉넉히) */
const noticeCount = (page, n, timeout = CLIENT_NOTICE_MS + 6000) => until(async () => (await notice(page)).count === n, { timeout });

async function scenarios(browser) {
  const page = await openPage(browser);
  handleDialogs(page);
  const logs = collectLogs(page);
  let from = 0;
  const run = async (title, gates) => {
    if (!page.url().startsWith(LIST)) await page.goto(LIST, { waitUntil: 'domcontentloaded' });
    await setGates(page, gates);
    from = logs.length;
    await page.reload({ waitUntil: 'domcontentloaded' });
    console.log(`--- ${title}`);
  };
  const names = `(${A.name}·${B.name}|${B.name}·${A.name})`;
  try {
    // 1. 아카커맨드 없음
    await run('아카커맨드 없음', { 'arca-command': 'off' });
    check('안내 배너가 뜸', await noticeCount(page, 1));
    const n1 = await notice(page);
    check('안내 배너 하나에 두 스크립트가 한 줄로', n1.count === 1 && new RegExp(`${names}: 아카커맨드`).test(n1.text), JSON.stringify(n1));
    check('안내 배너에 설치하기 버튼', n1.install);
    const p1 = await paletteNames(page, 800);
    check('아카커맨드가 없으면 / 팔레트가 뜨지 않음', p1.length === 0, p1.join(' '));
    check('클라이언트는 기능을 실행하지 않음', !logs.slice(from).some((l) => l.includes('기능 실행')), logs.slice(from).join(' / '));
    await clickNotice(page, 'close');
    check('닫기 → 배너가 사라짐', await noticeCount(page, 0, 1500));
    await page.reload({ waitUntil: 'domcontentloaded' });
    check('닫기는 그 페이지만: 새로 고치면 다시 뜸', await noticeCount(page, 1));
    await clickNotice(page, 'never');
    await sleep(300);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(CLIENT_NOTICE_MS + 1500);
    check('다시 보지 않기 → 새로 고쳐도 뜨지 않음', (await notice(page)).count === 0);

    // 2. 아카커맨드가 지연 로드 (클라이언트 먼저). 이어지기 전에는 배너가 뜨지 않을 만큼만 늦춘다
    await run('아카커맨드 1.5초 늦게', { 'arca-command': 1500 });
    check('늦게 뜬 아카커맨드에 두 스크립트가 이어짐', await waitConnected(logs, from), logs.slice(from).join(' / '));
    const p2 = await paletteNames(page);
    check('이어진 뒤 팔레트에 두 스크립트의 명령어', ['/tlist', '/tb', '/settings'].every((n) => p2.includes(n)), p2.join(' '));
    await sleep(CLIENT_NOTICE_MS);
    check('이어진 뒤 안내 배너 없음', (await notice(page)).count === 0);

    // 2-1. 클라이언트가 없음: 설정 화면은 정보 보기만으로 열린다
    await run('클라이언트 없음', { [A.id]: 'off', [B.id]: 'off' });
    await until(async () => (await paletteNames(page, 500)).includes('/settings'), { timeout: 8000 });
    const s2a = await settingsTabs(page);
    check('스크립트가 없어도 설정 화면은 정보 보기로 열림', s2a?.views?.join(',') === '정보*' && s2a.items.join(',') === '#self', JSON.stringify(s2a));

    // 3. 프로토콜 버전이 다른 스크립트가 아카커맨드에 hello (페이지에서 모킹): 아카커맨드의 알림과 정보 보기
    await run('프로토콜 버전이 다른 클라이언트', {});
    await waitConnected(logs, from);
    const toast3 = await toastAfter(page, () =>
      page.evaluate(() =>
        window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'hello', c: 'old#1', p: 99, info: { id: 'old', name: '옛스크립트', version: '9.9' } }) })),
      ),
    );
    check('아카커맨드가 알림으로 안내', toast3.includes('옛스크립트') && toast3.includes('아카커맨드를 업데이트'), toast3);
    const i3 = await readInfo(page, 'old');
    check(
      '정보 보기: 버전이 다른 스크립트는 ⚠ 호환성, 보기 전환의 정보에 ⚠ 1',
      !!i3 && i3.items.includes('old') && i3.states[i3.items.indexOf('old')] === '⚠ 호환성' && i3.views.at(-1).includes('⚠ 1'),
      JSON.stringify(i3),
    );
    check(
      '정보 보기: 호환되지 않음 안내와 메시지 프로토콜 버전·어느 쪽을 업데이트할지',
      !!i3 && i3.detail.includes('호환되지 않아') && i3.detail.includes('메시지 프로토콜 버전') && i3.detail.includes('99 ⚠') && i3.detail.includes('아카커맨드를 업데이트'),
      i3?.detail,
    );
    await closeSettings(page);
    check('모두 이어지면 안내 배너 없음', (await notice(page)).count === 0);

    // 3-1. 이어졌다가 다시 아카커맨드가 없음: 다시 보지 않기가 풀려 다시 뜬다
    await run('아카커맨드 다시 없음', { 'arca-command': 'off' });
    check('한 번 이어지면 다시 보지 않기가 풀림', await noticeCount(page, 1));

    // 3-2. 아카커맨드가 배너보다 늦게 뜨면 배너가 사라짐
    await run('아카커맨드 4초 늦게', { 'arca-command': 4000 });
    check('늦게 뜨는 동안은 안내 배너', await noticeCount(page, 1));
    check('아카커맨드가 뜨면 배너가 사라짐', await noticeCount(page, 0, 6000));

    // 4. 프로토콜 버전이 다른 아카커맨드 (아카커맨드를 끄고 페이지에서 ready를 모킹): 클라이언트의 안내 배너
    await run('프로토콜 버전이 다른 아카커맨드', { 'arca-command': 'off' });
    await until(() => countLogs(logs, from, /로드됨/) >= 2, { timeout: 8000 });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('arca-command:client', { detail: JSON.stringify({ t: 'ready', h: 'fake', p: 99, info: {} }) })));
    const n4 = await until(async () => {
      const x = await notice(page);
      return x.count === 1 && x.text.includes('버전이 맞지 않아') ? x : null;
    }, { timeout: CLIENT_NOTICE_MS + 4000 }) ?? (await notice(page));
    check('안내 배너가 버전 불일치로 바뀜 (어느 쪽을 업데이트할지)', n4.count === 1 && n4.text.includes('버전이 맞지 않아') && n4.text.includes('을(를) 업데이트'), n4.text);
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
/** 라이브러리 안내 배너가 cond를 채울 때까지 (뜨는 것은 대기 시간이 지나야 한다) */
const libNoticeUntil = (page, cond, timeout = LIBRARY_NOTICE_MS + 5000) =>
  until(async () => {
    const n = await libNotice(page);
    return cond(n) ? n : null;
  }, { timeout }).then(async (n) => n ?? libNotice(page));
/** @param {'close' | 'never'} which */
const clickLibNotice = (page, which) =>
  page.evaluate((w) => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="library-notice"]')?.shadowRoot?.querySelector(`.${w}`))?.click(), which);

/**
 * 설정 화면을 그 스크립트로 열어 명령어 보기의 탭·⚠ 줄을 읽고, 라이브러리 보기에서 그 스크립트(lib, 기본은 id)를 눌러 읽는다 (열어 둔다)
 * @param {string} id @param {string} [lib] 라이브러리 보기에서 누를 항목 (스크립트 id 또는 '#missing')
 */
async function openLibraries(page, id, lib = id) {
  const command = await openSettings(page, id);
  const warnRow = await page.evaluate(() => document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('.nav-warn')?.textContent ?? '');
  await clickAndRead(page, '[data-view="library"]');
  const library = await clickAndRead(page, `[data-lib="${lib}"]`);
  if (!command || !library) return null;
  return { tabs: command.tabs, warnTabs: command.warnTabs, warnRow, views: library.views, items: library.items, detail: library.detail };
}

/** 테스트 A의 `테스트 라이브러리 제공` 기능을 설정 화면에서 켜거나 끈다 (그 기능의 run signal이 abort되어 제공을 거둔다) */
async function setLibraryFeature(page, logs, on) {
  const from = logs.length;
  await openSettings(page, A.id);
  await page.evaluate((want) => {
    const root = document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot;
    /** @type {HTMLElement | null} */ (root?.querySelector('[data-id="test-library"]'))?.click();
    const box = /** @type {HTMLInputElement | null} */ (root?.querySelector('input[data-role="enabled"]'));
    if (box && box.checked !== want) box.click();
  }, on);
  // B가 받아 보는 상태가 바뀔 때까지
  await until(() => countLogs(logs, from, on ? /calc 상태: ready/ : /calc 상태: missing/) > 0, { timeout: 4000 });
  await closeSettings(page);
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
/**
 * 파일 끝에 빈 줄을 더했다 되돌려 그 스크립트를 HMR로 다시 띄운다. 두 번의 HMR(`HMR:` 로그)과 그 뒤 B의 `calc 상태: ready`를 기다린다
 * @param {string} rel @param {string[]} logs
 */
async function touchForHmr(rel, logs) {
  const file = `${ROOT}${rel}`;
  const before = await readFile(file, 'utf8');
  const from = logs.length;
  try {
    await writeFile(file, `${before}\n`);
    await until(() => countLogs(logs, from, /HMR:/) >= 1, { timeout: 10000 });
  } finally {
    await writeFile(file, before);
  }
  await until(() => countLogs(logs, from, /HMR:/) >= 2, { timeout: 10000 });
  const second = logs.findLastIndex((l) => /HMR:/.test(l));
  await until(() => countLogs(logs, second, /calc 상태: ready/) > 0, { timeout: 10000 });
  return from;
}

async function library(browser) {
  const page = await openPage(browser);
  handleDialogs(page);
  const logs = collectLogs(page);
  let from = 0;
  const load = async (title, { gates = {}, hide, version } = {}) => {
    if (!page.url().startsWith(LIST)) await page.goto(LIST, { waitUntil: 'domcontentloaded' });
    await setGates(page, gates);
    await setLibraryDebug(page, { hide, version });
    from = logs.length;
    await page.reload({ waitUntil: 'domcontentloaded' });
    console.log(`--- 라이브러리: ${title}`);
  };
  let featureOff = false;
  try {
    // 1. 기본: 이어지면 B가 A의 라이브러리를 받아 보고, 배너는 없다
    await load('기본');
    await waitConnected(logs, from);
    check('B가 A의 라이브러리를 받아 봄 (onChange)', await until(() => countLogs(logs, from, /calc 상태: ready v1\.2\.0/) > 0), logs.slice(from).join(' / '));

    // 설정 화면의 라이브러리 보기: B는 필요한 것, A는 제공하는 것과 쓰는 스크립트 (둘 다 명령어 스크립트 그룹)
    const sb = await openLibraries(page, B.id);
    check(
      '설정 라이브러리 보기: B의 필요한 것, ⚠ 없음',
      !!sb && sb.items.includes(B.id) && !sb.items.includes('#missing') && !sb.warnRow && sb.detail.includes('명령어 스크립트') && sb.detail.includes('필요한 것') && sb.detail.includes('arca-command-test/calc') && sb.detail.includes('✓ v1.2.0'),
      JSON.stringify(sb),
    );
    await closeSettings(page);
    const sa = await openLibraries(page, A.id);
    check('설정 라이브러리 보기: A의 제공하는 것과 쓰는 스크립트', !!sa && sa.detail.includes('제공하는 것') && sa.detail.includes('v1.2.0') && sa.detail.includes(B.name), JSON.stringify(sa?.detail));
    await closeSettings(page);

    // 라이브러리 스크립트(설정 탭 없이 라이브러리만 제공): 명령어 보기의 탭에 없고, 열면 라이브러리 보기로
    await page.evaluate(() => {
      const send = (m) => window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify(m) }));
      send({ t: 'hello', c: 'lib#1', p: 1, info: { id: 'fakelib', name: '모킹 라이브러리', version: '0.1.0' } });
      send({ t: 'provide', c: 'lib#1', k: '1', name: 'fakelib/x', version: '1.0.0', description: '테스트용 서비스' });
    });
    const sl = await settingsTabs(page, 'fakelib');
    check(
      '설정: 라이브러리 스크립트는 라이브러리 보기에만',
      !!sl && sl.views?.join(',') === '명령어,라이브러리*,정보' && sl.tabs.length === 0 && sl.items.includes('fakelib') && sl.detail.includes('라이브러리 스크립트') && sl.detail.includes('fakelib/x') && sl.detail.includes('쓰는 스크립트 없음'),
      JSON.stringify(sl),
    );
    const sc = await settingsTabs(page, A.id);
    check('설정: 명령어 보기의 탭에는 라이브러리 스크립트가 없음', !!sc && !sc.tabs.some((x) => x.startsWith('모킹')), JSON.stringify(sc?.tabs));
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'bye', c: 'lib#1' }) })));

    // 2. 끄면 사라짐: A의 기능을 끄면(signal abort) 안내 배너와 설정 화면의 ⚠, 다시 켜면 배너가 사라진다
    featureOff = true;
    await setLibraryFeature(page, logs, false);
    const gone = await libNoticeUntil(page, (n) => n.shown);
    check('사라지면 안내 배너 (설치하기·사이트 테마)', gone.shown && gone.text.includes(`${B.name}: ${A.name}이(가) 있어야`) && gone.install === 1 && ['dark', 'light'].includes(gone.theme), JSON.stringify(gone));
    const sw = await openLibraries(page, B.id, '#missing');
    check(
      '설정: B 탭·보기 전환에 ⚠, 목록 아래 ⚠ 줄, 없는 라이브러리에 설치하기',
      !!sw && sw.warnTabs.join(',') === B.id && sw.warnRow.includes('⚠') && sw.views?.[1]?.includes('⚠ 1') && sw.detail.startsWith('없는 라이브러리') && sw.detail.includes('⚠ 없음') && sw.detail.includes('설치하기') && sw.detail.includes(B.name),
      JSON.stringify(sw),
    );
    await closeSettings(page);
    await setLibraryFeature(page, logs, true);
    featureOff = false;
    check('다시 제공하면 안내 배너가 사라짐', !(await libNoticeUntil(page, (n) => !n.shown, 3000)).shown);

    // 3. 실제 HMR: 제공 쪽(A)과 아카커맨드가 다시 떠도 재등록한다 (판단은 유닛 테스트, 여기서는 Vite HMR로 정리·재실행되는지)
    await touchForHmr('packages/test-client/src/features/test-library/index.js', logs);
    const s1 = await runForToast(page, 'tbl 2 2');
    check('A가 HMR로 다시 뜨면 다시 제공', s1.includes('합 4'), s1);
    const hmrFrom = await touchForHmr('packages/arca-command-core/src/host.js', logs);
    check('아카커맨드가 HMR로 다시 뜨면 제공·구독을 다시 보냄', countLogs(logs, hmrFrom, /라이브러리 제공: 아카커맨드 테스트/) > 0, logs.slice(hmrFrom).join(' / '));
    const s2 = await runForToast(page, 'tbl 3 3');
    check('아카커맨드 HMR 뒤 호출', s2.includes('합 6'), s2);

    // 4. 제공 쪽 없음: 안내 배너·다시 보지 않기
    await load('A 없음', { gates: { [A.id]: 'off' } });
    const n1 = await libNoticeUntil(page, (n) => n.shown);
    check('A가 없으면 안내 배너', n1.shown && n1.text.includes(`${A.name}이(가) 있어야`), JSON.stringify(n1));
    // 시작 지연 장치로 막은 A는 자기 안내 배너(아카커맨드 필요)를 띄우지만, B는 아카커맨드와 이어졌으므로 그 배너에 없다
    await noticeCount(page, 1);
    check('B는 클라이언트의 안내 배너(아카커맨드 없음)에 없음', !(await notice(page)).text.includes(B.name), (await notice(page)).text);
    await clickLibNotice(page, 'never');
    await sleep(300);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(LIBRARY_NOTICE_MS + 2000);
    check('다시 보지 않기 → 새로 고쳐도 뜨지 않음', !(await libNotice(page)).shown);

    // 5. 지연 로드: 배너는 뜨지 않고, 한 번 쓸 수 있게 되면 다시 보지 않기가 풀린다
    await load('A 1.5초 늦게', { gates: { [A.id]: 1500 } });
    await until(() => countLogs(logs, from, /calc 상태: ready/) > 0, { timeout: 10000 });
    await sleep(LIBRARY_NOTICE_MS);
    check('늦게 떠도 안내 배너 없음', !(await libNotice(page)).shown);
    await load('A 없음 (다시 보지 않기 풀림)', { gates: { [A.id]: 'off' } });
    check('한 번 쓸 수 있게 되면 다시 보지 않기가 풀림', (await libNoticeUntil(page, (n) => n.shown)).shown);

    // 6. 버전 불일치: 안내 배너가 어느 쪽을 업데이트할지 알린다
    await load('A가 2.0.0을 제공', { version: '2.0.0' });
    const v1 = await libNoticeUntil(page, (n) => n.shown);
    check('안내 배너: 쓰는 쪽을 업데이트', v1.shown && v1.text.includes(`${B.name}을(를) 업데이트`), v1.text);
    await load('A가 0.9.0을 제공', { version: '0.9.0' });
    const v2 = await libNoticeUntil(page, (n) => n.shown);
    check('안내 배너: 제공 쪽을 업데이트 (업데이트하기)', v2.shown && v2.text.includes('v1.0.0 이상으로 업데이트') && v2.text.includes('업데이트하기'), v2.text);

    // 7. 옛 아카커맨드 모킹 (ready의 services에 provide가 없음): 클라이언트의 배너만, 명령어는 그대로
    await load('옛 아카커맨드', { hide: 'provide' });
    await waitConnected(logs, from);
    const old = (await until(async () => {
      const x = await notice(page);
      return x.count === 1 && x.text.includes('아카커맨드와 버전이 맞지 않아') ? x : null;
    }, { timeout: CLIENT_NOTICE_MS + 5000 })) ?? (await notice(page));
    check('클라이언트의 안내 배너: 아카커맨드를 업데이트', old.count === 1 && old.text.includes(`${B.name}: 아카커맨드와 버전이 맞지 않아`) && old.text.includes('아카커맨드을(를) 업데이트'), old.text);
    await sleep(Math.max(0, LIBRARY_NOTICE_MS - CLIENT_NOTICE_MS));
    check('옛 아카커맨드는 라이브러리 배너를 그리지 않음', !(await libNotice(page)).shown);
    const p7 = await paletteNames(page);
    check('옛 아카커맨드여도 명령어는 그대로', ['/tlist', '/tb', '/tbl'].every((n) => p7.includes(n)), p7.join(' '));

    const errs = logs.filter((l) => /오류|error/i.test(l) && !l.includes('(provide)'));
    check('라이브러리 테스트 중 스크립트 오류 로그 없음', errs.length === 0, errs.join(' / '));
  } finally {
    if (featureOff) await setLibraryFeature(page, logs, true).catch(() => {});
    await setGates(page, {}).catch(() => {});
    await setLibraryDebug(page, {}).catch(() => {});
    await releasePage(browser, page);
  }
}

const started = Date.now();
await withBrowser(async (browser) => {
  const finder = await openPage(browser);
  LIST = await findTestChannel(finder);
  console.log(`테스트 채널: ${LIST} (묶음: ${what})`);
  await releasePage(browser, finder);
  const timed = async (name, fn) => {
    const t = Date.now();
    await fn();
    console.log(`(${name} ${Math.round((Date.now() - t) / 1000)}초)`);
  };
  if (what === 'smoke') await timed('smoke', () => basic(browser, false));
  if (what === 'basic' || what === 'all') await timed('basic', () => basic(browser, true));
  if (what === 'scenarios' || what === 'all') await timed('scenarios', () => scenarios(browser));
  if (what === 'library' || what === 'all') await timed('library', () => library(browser));
});
console.log(`${fails ? `실패 ${fails}` : '모두 통과'} (${Math.round((Date.now() - started) / 1000)}초)`);
process.exitCode = fails ? 1 : 0;
