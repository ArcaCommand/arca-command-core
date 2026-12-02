// 아카커맨드를 실제 페이지에서 테스트한다. 다른 저장소 없이 이 저장소의 테스트 클라이언트(packages/test-client)로 한다.
// 판단·프로토콜·브리지는 유닛 테스트(`pnpm test`)가 맡고, 여기서는 사이트·Tampermonkey·화면에 닿는 것만 본다.
//   node tools/browser/command-check.mjs [--firefox] [smoke|basic|scenarios|library|all]
//   smoke(기본): 평소에 돌리는 묶음. 두 스크립트가 샌드박스를 넘어 이어지는지(팔레트·라이브러리 호출), 설정 화면, 기능의 화면과 테마,
//          글쓰기 본문(목록·그리드·후보 이미지·target·insertHtml·업로드), 댓글창, 아카커맨드 없음 안내 배너
//   basic: smoke에 더해 새 버전 확인(host.js → GitHub), 드롭다운이 화면 안에 놓이는지(레이아웃), 본문 remove(contenteditable)
//   scenarios: 아카커맨드 없음(안내 배너·닫기·다시 보지 않기)·지연 로드, 프로토콜 버전이 다른 스크립트(host.js의 알림)·아카커맨드(안내 배너)
//   library: 끄면 안내 배너, 실제 HMR 재등록, 제공 쪽 없음·늦게·버전 불일치·옛 아카커맨드의 안내 배너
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
      names: [...root.querySelectorAll('.nav .tab .tab-name')].map((t) => t.textContent ?? ''),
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
/** 설정 화면에서 그 스크립트의 명령어(목록 이름)를 켜거나 끄고 닫는다 @param {string} id @param {string} name @param {boolean} on */
async function setCommandEnabled(page, id, name, on) {
  await openSettings(page, id);
  await page.evaluate((n) => {
    const root = document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot;
    const tab = [...(root?.querySelectorAll('.nav .tab') ?? [])].find((t) => t.querySelector('.tab-name')?.textContent === n);
    /** @type {HTMLElement | undefined} */ (tab)?.click();
  }, name);
  await page.evaluate((want) => {
    const box = /** @type {HTMLInputElement | null} */ (document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('input[data-role="enabled"]'));
    if (box && box.checked !== want) box.click();
  }, on);
  // 클라이언트가 저장하고 새 값을 돌려주면 목록의 켜짐·꺼짐이 바뀐다
  await until(async () => {
    const r = await readSettings(page);
    const i = r?.names.indexOf(name) ?? -1;
    return i >= 0 && r?.states[i] === (on ? '켜짐' : '꺼짐');
  }, { timeout: 3000 });
  await closeSettings(page);
}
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
    const s = await settingsTabs(page, A.id);
    check('설정 탭은 이름순, 테스트로 열면 그 탭', s?.tabs.join(',') === `${A.name}*,${B.name}`, JSON.stringify(s?.tabs));
    check(
      '설정 목록: 맨 위 공통 설정, 구분선 아래 등록한 명령어(title이 있으면 그 이름) (공통 설정 섹션은 항목이 아님)',
      !!s && s.items[0] === '#common' && s.dividers === 1 && s.names.slice(1, 4).join(',') === '/tlist,/tgrid,/tasync' && s.names.includes('/thost') && s.names.includes('결과 모양') && !s.names.includes('/tresult') && !s.names.includes('테스트 모듈'),
      JSON.stringify(s?.names),
    );
    // 끈 명령어는 팔레트에서 빠지고, 켜면 돌아온다 (값은 테스트 A가 저장한다)
    await setCommandEnabled(page, A.id, '/tlist', false);
    const off = await paletteNames(page);
    await setCommandEnabled(page, A.id, '/tlist', true);
    const on = await paletteNames(page);
    check('설정에서 끈 명령어는 팔레트에서 빠지고 켜면 돌아옴', !off.includes('/tlist') && off.includes('/thost') && on.includes('/tlist'), `${off.join(' ')} → ${on.join(' ')}`);
    check('보기 전환: 명령어 | 라이브러리 | 정보 (A가 라이브러리를 제공)', s?.views?.join(',') === '명령어*,라이브러리,정보', JSON.stringify(s?.views));

    if (full) {
      // 화면 동작은 유닛 테스트(settings/panel.test.js)가 본다. 여기서는 host.js가 넘긴 새 버전 확인(GitHub)과 실제 레이아웃만
      await readInfo(page);
      await clickSettings(page, '[data-update-check]');
      const upd = await until(async () => {
        const r = await readSettings(page);
        return r && /최신 버전 \(v[\d.]+\)|새 버전 v[\d.]+/.test(r.detail) ? r : null;
      }, { timeout: 10000 });
      check('정보 보기: 새 버전 확인 (GitHub 최신 Release와 견줌)', !!upd, upd?.detail ?? (await readSettings(page))?.detail);
      await closeSettings(page);

      await openSettings(page, A.id);
      await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('.picker-button'))?.focus());
      await page.keyboard.press('ArrowDown');
      const menu = await until(() => page.evaluate(() => {
        const m = /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('.script-menu'));
        if (!m || m.hidden) return null;
        const r = m.getBoundingClientRect();
        return { inView: r.width > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth };
      }), { timeout: 1500 });
      check('드롭다운: 열면 화면 안에 놓임', !!menu?.inView, JSON.stringify(menu));
      await page.keyboard.press('Escape');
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

      await clearBody(page);

      // 그리드: 그룹·이미지
      await page.keyboard.type('/tgrid');
      await pickerUntil(page, (p) => p.open);
      await page.keyboard.press('Enter');
      const g1 = await pickerUntil(page, (p) => p.layout === 'grid' && p.items.length === 8 && p.canvases > 0);
      check('/tgrid Enter → 그리드와 그룹', g1.layout === 'grid' && g1.items.length === 8 && ['빨강', '노랑'].every((x) => g1.text.includes(x)), `${g1.layout} ${g1.items.length}`);
      check('후보 이미지(picture) → canvas', g1.canvases > 0, g1.canvases);
      // Esc로 닫은 그리드는 명령어 글자를 남긴다
      await closePicker(page);
      await clearBody(page);

      if (full) {
        // 키 흐름·결과 값은 유닛 테스트(field/field.test.js, 댓글창)가 본다. 본문(contenteditable)에서만 도는 지우기(빈 줄의 <br> 되살리기)만
        await page.keyboard.type('/tresult 지우기');
        await pickerUntil(page, (p) => p.items.length > 0);
        await page.keyboard.press('Enter');
        const h3 = await bodyUntil(page, (h) => !h.includes('/tresult'));
        check('본문 remove → 명령어 글자 지우고 빈 줄은 이어 쓸 수 있게', !h3.includes('/tresult') && /<br>/.test(h3), h3.slice(0, 200));
        await clearBody(page);
      }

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
      const n = await noticeBoth(page);
      check('아카커맨드가 없으면 안내 배너 하나 (두 스크립트, 아카커맨드 설치 카드)', n.count === 1 && n.solo && n.entries.length === 2 && n.text.includes('아카커맨드를 설치'), JSON.stringify(n));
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
    let entries = [];
    try {
      entries = Object.keys(JSON.parse(hosts[0]?.getAttribute('data-entries') || '{}'));
    } catch {}
    return {
      count: hosts.length,
      // solo: 아카커맨드 없음 카드(스크립트 이름 없음). 아니면 스크립트별 목록
      solo: !!root?.querySelector('.solo'),
      entries,
      rows: root?.querySelectorAll('.lines li').length ?? 0,
      text: root?.querySelector('.box')?.textContent?.replace(/\s+/g, ' ') ?? '',
      install: !!root?.querySelector('.install'),
    };
  });
/**
 * 안내 배너에 두 스크립트(A·B)가 다 들어올 때까지 기다린다. 스크립트마다 자기가 뜬 때부터 대기 시간을 세고 줄을 더하므로,
 * 배너가 뜬 직후에는 먼저 뜬 스크립트의 줄만 있을 수 있다. 끝내 다 들어오지 않으면 마지막 모양을 돌려준다.
 * 첫 줄이 뜬 때부터 다 들어온 때까지(lagMs)를 함께 돌려준다.
 */
async function noticeBoth(page) {
  let first = 0;
  const both = await until(async () => {
    const x = await notice(page);
    if (x.count && !first) first = Date.now();
    return x.entries.includes(A.name) && x.entries.includes(B.name) ? x : null;
  }, { timeout: CLIENT_NOTICE_MS + 6000 });
  return both ? { ...both, lagMs: Date.now() - first } : await notice(page);
}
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
  try {
    // 1. 아카커맨드 없음
    await run('아카커맨드 없음', { 'arca-command': 'off' });
    check('안내 배너가 뜸', await noticeCount(page, 1));
    const n1 = await noticeBoth(page);
    check('안내 배너 하나: 스크립트 이름 없는 아카커맨드 설치 카드', n1.count === 1 && n1.solo && n1.entries.length === 2 && !n1.text.includes(A.name) && !n1.text.includes(B.name), JSON.stringify(n1));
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

    // 3. 프로토콜 버전이 다른 스크립트가 호환 층에 announce (페이지에서 모킹): host.js가 연결한 알림 (정보 보기는 유닛 테스트)
    await run('프로토콜 버전이 다른 클라이언트', {});
    await waitConnected(logs, from);
    const toast3 = await toastAfter(page, () =>
      page.evaluate(() =>
        window.dispatchEvent(new CustomEvent('arca-command:compat', { detail: JSON.stringify({ t: 'announce', role: 'client', id: 'old#1', name: '옛스크립트', version: '9.9', p: 99, ask: true }) })),
      ),
    );
    check('아카커맨드가 알림으로 안내', toast3.includes('옛스크립트') && toast3.includes('아카커맨드를 업데이트'), toast3);
    check('모두 이어지면 안내 배너 없음', (await notice(page)).count === 0);

    // 3-1. 이어졌다가 다시 아카커맨드가 없음: 다시 보지 않기가 풀려 다시 뜬다
    await run('아카커맨드 다시 없음', { 'arca-command': 'off' });
    check('한 번 이어지면 다시 보지 않기가 풀림', await noticeCount(page, 1));

    // 3-2. 아카커맨드가 배너보다 늦게 뜨면 배너가 사라짐
    await run('아카커맨드 4초 늦게', { 'arca-command': 4000 });
    check('늦게 뜨는 동안은 안내 배너', await noticeCount(page, 1));
    check('아카커맨드가 뜨면 배너가 사라짐', await noticeCount(page, 0, 6000));

    // 4. 프로토콜 버전이 다른 아카커맨드 (아카커맨드를 끄고 페이지에서 호환 층 announce를 모킹): 클라이언트의 안내 배너
    await run('프로토콜 버전이 다른 아카커맨드', { 'arca-command': 'off' });
    await until(() => countLogs(logs, from, /로드됨/) >= 2, { timeout: 8000 });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('arca-command:compat', { detail: JSON.stringify({ t: 'announce', role: 'host', id: 'fake', name: '아카커맨드', version: '9.9.9', p: 99, ask: true }) })));
    const n4 = await until(async () => {
      const x = await notice(page);
      return x.count === 1 && x.text.includes('버전 맞지 않음') ? x : null;
    }, { timeout: CLIENT_NOTICE_MS + 4000 }) ?? (await notice(page));
    check('안내 배너가 스크립트별 버전 불일치로 바뀜 (어느 쪽을 업데이트할지)', n4.count === 1 && !n4.solo && n4.rows === 2 && n4.text.includes(`버전 맞지 않음 · ${A.name} 업데이트`), n4.text);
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

/** 테스트 A의 테스트 라이브러리를 거두거나 다시 제공한다 (디버그 빌드의 `arca-command-test:library` 이벤트, library/test-library.js) */
async function setLibraryProvided(page, logs, on) {
  const from = logs.length;
  await page.evaluate((want) => window.dispatchEvent(new CustomEvent('arca-command-test:library', { detail: JSON.stringify({ on: want }) })), on);
  // B가 받아 보는 상태가 바뀔 때까지
  await until(() => countLogs(logs, from, on ? /calc 상태: ready/ : /calc 상태: missing/) > 0, { timeout: 4000 });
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
  let libraryOff = false;
  try {
    // 1. 기본: 이어지면 B가 A의 라이브러리를 받아 보고, 배너는 없다
    await load('기본');
    await waitConnected(logs, from);
    check('B가 A의 라이브러리를 받아 봄 (onChange)', await until(() => countLogs(logs, from, /calc 상태: ready v1\.2\.0/) > 0), logs.slice(from).join(' / '));

    // 2. 거두면 사라짐: 실제로 제공을 거두면(signal abort) 안내 배너, 다시 제공하면 사라진다 (설정 화면의 ⚠는 유닛 테스트)
    libraryOff = true;
    await setLibraryProvided(page, logs, false);
    const gone = await libNoticeUntil(page, (n) => n.shown);
    check('사라지면 안내 배너 (설치하기·사이트 테마)', gone.shown && gone.text.includes(B.name) && gone.text.includes(`${A.name} 없음`) && gone.install === 1 && ['dark', 'light'].includes(gone.theme), JSON.stringify(gone));
    await setLibraryProvided(page, logs, true);
    libraryOff = false;
    check('다시 제공하면 안내 배너가 사라짐', !(await libNoticeUntil(page, (n) => !n.shown, 3000)).shown);

    // 3. 실제 HMR: 제공 쪽(A)과 아카커맨드가 다시 떠도 재등록한다 (판단은 유닛 테스트, 여기서는 Vite HMR로 정리·재실행되는지)
    await touchForHmr('packages/test-client/src/library/test-library.js', logs);
    const s1 = await runForToast(page, 'tbl 2 2');
    check('A가 HMR로 다시 뜨면 다시 제공', s1.includes('합 4'), s1);
    const hmrFrom = await touchForHmr('packages/arca-command-core/src/host.js', logs);
    check('아카커맨드가 HMR로 다시 뜨면 제공·구독을 다시 보냄', countLogs(logs, hmrFrom, /라이브러리 제공: 아카커맨드 테스트/) > 0, logs.slice(hmrFrom).join(' / '));
    const s2 = await runForToast(page, 'tbl 3 3');
    check('아카커맨드 HMR 뒤 호출', s2.includes('합 6'), s2);

    // 4. 제공 쪽 없음: 안내 배너·다시 보지 않기
    await load('A 없음', { gates: { [A.id]: 'off' } });
    const n1 = await libNoticeUntil(page, (n) => n.shown);
    check('A가 없으면 안내 배너', n1.shown && n1.text.includes(B.name) && n1.text.includes(`${A.name} 없음`), JSON.stringify(n1));
    // 시작 지연 장치로 막은 A는 자기 안내 배너(아카커맨드 필요)를 띄우지만, B는 아카커맨드와 이어졌으므로 그 배너에 없다
    await noticeCount(page, 1);
    check('B는 클라이언트의 안내 배너(아카커맨드 없음)에 없음', !(await notice(page)).entries.includes(B.name), JSON.stringify(await notice(page)));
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
    check('안내 배너: 쓰는 쪽을 업데이트', v1.shown && v1.text.includes(`맞지 않음 · ${B.name} 업데이트`) && v1.install === 0, v1.text);
    await load('A가 0.9.0을 제공', { version: '0.9.0' });
    const v2 = await libNoticeUntil(page, (n) => n.shown);
    check('안내 배너: 제공 쪽을 업데이트 (업데이트 버튼)', v2.shown && v2.text.includes('v1.0.0 이상 필요') && v2.install === 1, JSON.stringify(v2));

    // 7. 옛 아카커맨드 모킹 (ready의 services에 provide가 없음): 클라이언트의 배너만, 명령어는 그대로
    await load('옛 아카커맨드', { hide: 'provide' });
    await waitConnected(logs, from);
    const old = (await until(async () => {
      const x = await notice(page);
      return x.count === 1 && x.text.includes('아카커맨드가 옛 버전') ? x : null;
    }, { timeout: CLIENT_NOTICE_MS + 5000 })) ?? (await notice(page));
    check('클라이언트의 안내 배너: 아카커맨드를 업데이트', old.count === 1 && !old.solo && old.text.includes(B.name) && old.text.includes('아카커맨드가 옛 버전') && old.install, old.text);
    await sleep(Math.max(0, LIBRARY_NOTICE_MS - CLIENT_NOTICE_MS));
    check('옛 아카커맨드는 라이브러리 배너를 그리지 않음', !(await libNotice(page)).shown);
    const p7 = await paletteNames(page);
    check('옛 아카커맨드여도 명령어는 그대로', ['/tlist', '/tb', '/tbl'].every((n) => p7.includes(n)), p7.join(' '));

    const errs = logs.filter((l) => /오류|error/i.test(l) && !l.includes('(provide)'));
    check('라이브러리 테스트 중 스크립트 오류 로그 없음', errs.length === 0, errs.join(' / '));
  } finally {
    if (libraryOff) await setLibraryProvided(page, logs, true).catch(() => {});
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
