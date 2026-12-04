// 아카커맨드를 실제 브라우저·Tampermonkey로 테스트한다. 다른 저장소 없이 이 저장소의 테스트 클라이언트(packages/test-client)로 한다.
// 판단·프로토콜·브리지·화면의 키와 그리기는 유닛 테스트(`pnpm test`)가 맡는다. 여기서는 실제 레이아웃·Tampermonkey(샌드박스·HMR)·사이트만 본다.
//   node tools/browser/command-check.mjs [--firefox] [smoke|ui|basic|scenarios|library|harness|all]
// 묶음은 두 곳에서 돈다.
//   하네스(tools/browser/harness.mjs): 로컬 빈 페이지. 디버그 빌드 헤더의 @include로 Tampermonkey가 세 스크립트를 실제로 주입한다.
//          사이트에 가지 않으므로 봇 검사·사이트 쓰기 걱정이 없다.
//     ui: 화면이 화면 안에 놓이는지(팔레트 가운데·토스트·피커 위치와 위로 뒤집기·그리드 칸·설정 화면과 드롭다운·좁은 창), 입력 변환(/tmd),
//         사이트 테마로 열고 따라가는지, 화면 안에서 친 키가 페이지로 새지 않는지(stopKeyLeaks)
//     basic: 두 스크립트가 샌드박스를 넘어 이어지는지(팔레트·/thost·라이브러리 호출), 새 버전 확인(host.js → GitHub), 기능의 화면과 테마 따라가기
//     scenarios: 아카커맨드 없음(두 스크립트가 안내 배너 하나를 함께 씀), 아카커맨드가 답했는데 이어지지 못함([다시 연결]), 프로토콜 버전이 다른 스크립트(host.js의 알림)
//     library: 끄면 안내 배너, 실제 HMR 재등록, 제공 쪽 없음·늦게·버전 불일치·옛 아카커맨드의 라이브러리 안내 배너
//     harness = ui + basic + scenarios + library
//   아카라이브(실제 사이트):
//     smoke(기본): 사이트가 바뀌면 깨지는 것만. 세 스크립트 주입·연결, 사이트 테마, 글쓰기 본문 에디터(목록·후보 이미지·remove·target·insertHtml·입력 변환·업로드)
//   all = harness + smoke (배포하려고 버전을 올리기 전에)
// 테스트용 개발 서버(`pnpm dev:test`)의 스크립트를 설치(`browser:install`)해 두고 쓴다. 테스트 채널은 아카라이브 메인 페이지에서 처음 보이는 채널이다.
// 고정 시간을 기다리지 않고 조건(로그·DOM)이 맞을 때까지 기다린다(until). 안내 배너가 "뜨지 않음"을 볼 때만 배너의 대기 시간만큼 기다린다.
// scenarios·library는 디버그 빌드의 시작 지연 장치(platform/debug-gate.js, localStorage `arca-command:debug-start:<id>`)로 뜨는 순서를 바꾼다.
// 사이트에 남는 동작은 하지 않는다 (글·댓글 등록 없음, 쓴 본문·댓글은 비운다. withBrowser가 쓰기 요청도 막는다: /tupload는 "올리지 못함"이 맞다).
// 브라우저는 닫지 않는다. 닫을지는 턴이 끝날 때 정한다.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { devPorts, findTestChannel, handleDialogs, ignoreBrokenPipe, openPage, pickBrowser, releasePage, scriptLogPrefix } from './profiles.mjs';
import { startHarness } from './harness.mjs';
import { PROTOCOL } from '../../packages/arca-command-client/src/protocol.js';

ignoreBrokenPipe();
const { mod, rest, firefox } = await pickBrowser();
const { withBrowser } = mod;
const what = rest[0] ?? 'smoke';
const HARNESS_SUITES = ['ui', 'basic', 'scenarios', 'library'];
const SUITES = ['smoke', ...HARNESS_SUITES, 'harness', 'all'];
if (!SUITES.includes(what)) throw new Error(`묶음은 ${SUITES.join('·')} 중 하나다: ${what}`);
/** @param {string} suite */
const wants = (suite) => what === suite || what === 'all' || (what === 'harness' && HARNESS_SUITES.includes(suite));

/** 테스트 클라이언트 두 판 (packages/test-client/src/variant.js) */
const A = { id: 'arca-command-test', name: '아카커맨드 테스트' };
const B = { id: 'arca-command-test-b', name: '아카커맨드 테스트 B' };
const IDS = ['arca-command', A.id, B.id];

/** 안내 배너가 뜨기 전에 기다리는 시간 (arca-command-client notice.js의 waitMs, command/library-notice.js의 WAIT_MS) */
const CLIENT_NOTICE_MS = 2000;
const LIBRARY_NOTICE_MS = 3000;

const PORTS = devPorts();
const lacking = IDS.filter((id) => !(id in PORTS));
if (lacking.length) throw new Error(`테스트 서버에 ${lacking.join(', ')}이(가) 없다. \`pnpm dev:test\`를 다시 띄운 뒤 \`pnpm browser:install\``);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'OK ' : 'FAIL'} ${name}${extra ? ` — ${String(extra).slice(0, 300)}` : ''}`);
  if (!ok) fails++;
};

/** 하네스 주소 (withBrowser 전에 띄운다) @type {{ list: string, write: string, origin: string } | null} */
let H = null;
/** 아카라이브 테스트 채널의 글 목록 주소 (smoke를 돌릴 때 withBrowser 안에서 정한다) */
let SITE_LIST = '';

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

// ── 페이지에서 읽는 것 ──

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
/** 입력 필드 피커(command-list)의 모양: 열렸는지·목록/그리드·항목·줄 수·이미지(canvas) 수·글자 */
const picker = (page) =>
  page.evaluate(() => {
    const h = document.querySelector('[data-arca-command="command-list"]');
    const p = /** @type {HTMLElement | null} */ (h?.shadowRoot?.querySelector('.picker') ?? null);
    if (!p || p.hidden) return { open: false, layout: null, items: [], rows: 0, canvases: 0, text: '' };
    const opts = [...p.querySelectorAll('[role="option"]')];
    return {
      open: true,
      layout: p.dataset.layout,
      items: opts.map((o) => o.textContent.replace(/\s+/g, ' ').trim()),
      // 그리드면 한 줄에 여러 칸이 놓인다
      rows: new Set(opts.map((o) => Math.round(o.getBoundingClientRect().top))).size,
      canvases: p.querySelectorAll('canvas').length,
      text: p.textContent.replace(/\s+/g, ' ').trim(),
    };
  });
/** 피커가 cond를 채울 때까지 기다려 읽는다 */
const pickerUntil = (page, cond, timeout = 3000) => until(async () => {
  const p = await picker(page);
  return cond(p) ? p : null;
}, { timeout }).then(async (p) => p ?? picker(page));
/** 피커가 열려 있으면 Esc로 닫는다 (두 번째 단계·그리드는 여러 번) */
async function closePicker(page) {
  for (let i = 0; i < 3 && (await picker(page)).open; i++) {
    await page.keyboard.press('Escape');
    await until(async () => !(await picker(page)).open, { timeout: 700 });
  }
}

/** 화면 이름의 섀도 루트 안 요소의 위치 (보이지 않으면 null) */
const rectOf = (page, host, selector) =>
  page.evaluate((h, sel) => {
    const el = /** @type {HTMLElement | null} */ (document.querySelector(`[data-arca-command="${h}"]`)?.shadowRoot?.querySelector(sel));
    if (!el || el.closest('[hidden]')) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, left: r.left, bottom: r.bottom, right: r.right, width: r.width, height: r.height, vw: innerWidth, vh: innerHeight };
  }, host, selector);
/** @param {{ top: number, left: number, bottom: number, right: number, width: number, height: number, vw: number, vh: number } | null} r */
const inView = (r) => !!r && r.width > 0 && r.height > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= r.vh + 0.5 && r.right <= r.vw + 0.5;
/** 화면 호스트의 data-theme과 안쪽 요소의 배경색 */
const themeOf = (page, host, selector) =>
  page.evaluate((h, sel) => {
    const el = /** @type {HTMLElement | null} */ (document.querySelector(`[data-arca-command="${h}"]`));
    const inner = el?.shadowRoot?.querySelector(sel);
    return { theme: el?.dataset.theme ?? null, bg: inner ? getComputedStyle(inner).backgroundColor : null };
  }, host, selector);
/** 사이트 테마를 바꾼다 (아카라이브처럼 <html>의 theme-dark·theme-light) @param {boolean} dark */
const setSiteDark = (page, dark) =>
  page.evaluate((d) => {
    document.documentElement.classList.toggle('theme-dark', d);
    document.documentElement.classList.toggle('theme-light', !d);
  }, dark);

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
    return { detail: root.querySelector('.detail')?.textContent?.replace(/\s+/g, ' ').trim() ?? '' };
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
/** 스크립트 오류 로그 (except에 맞는 기대한 실패는 뺀다) */
const errorLogs = (logs, except) => logs.filter((l) => /오류|error/i.test(l) && !(except && except.test(l)));

/**
 * 페이지의 오류를 모은다: 페이지 오류와, 하네스·테스트 서버에서 온 코드가 낸 콘솔 오류.
 * 테스트 프로필의 다른 유저스크립트(다른 프로젝트의 개발 스크립트 등)가 낸 오류는 세지 않는다
 */
function collectErrors(page) {
  const origins = [H?.origin, ...Object.values(PORTS).flatMap((p) => [`http://127.0.0.1:${p}`, `http://localhost:${p}`])].filter(Boolean);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    const at = m.location()?.url ?? '';
    if (m.type() === 'error' && origins.some((o) => at.startsWith(/** @type {string} */ (o)))) errors.push(`${m.text()} (${at})`);
  });
  return errors;
}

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

/** 하네스 탭을 열고 그 주소로 간다. 키가 페이지로 들어가도록 창을 앞으로 가져온다 */
async function openHarness(browser, url) {
  const page = await openPage(browser);
  handleDialogs(page);
  const logs = collectLogs(page);
  const errors = collectErrors(page);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  // Firefox는 빈 탭(특권 페이지)에서 창 크기를 못 바꾸므로 페이지로 간 뒤에 정한다
  await page.setViewport({ width: 1280, height: 800 });
  // 주소창 등 브라우저 화면에 포커스가 남아 있으면 Chrome이 키를 페이지로 보내지 않는다
  await page.bringToFront();
  return { page, logs, errors };
}
/** 탭을 치운다 (하네스에서 바꾼 창 크기도 되돌린다) */
async function closeTab(browser, page) {
  await setGates(page, {}).catch(() => {});
  await page.setViewport(null).catch(() => {});
  await releasePage(browser, page);
}

// ── 입력 변환 (/tmd, test-client commands/transform.js) ──

/**
 * /tmd로 마크다운 입력 모드를 켜고 끈다. 켬·끔 토스트 글자를 돌려준다
 * @param {any} page @param {() => Promise<void>} focus 명령어를 칠 칸에 커서를 둔다
 */
async function toggleTmd(page, focus) {
  await focus();
  return toastAfter(page, async () => {
    await page.keyboard.type('/tmd');
    await pickerUntil(page, (p) => p.open);
    await page.keyboard.press('Enter');
  }, { cond: (t) => t.includes('tmd: 마크다운 입력 모드') });
}

/**
 * 본문에서 입력 변환을 본다: 친 `**굵게**`가 굵은 글씨로(이어 친 글자는 그 밖에, 보이지 않는 글자는 남지 않게), 줄 처음의 `# `가 제목 줄로. 모드를 끄면 바꾸지 않는다
 * @param {any} page @param {string} where 결과 이름 앞에 붙일 곳 @param {() => Promise<void>} focus 본문을 비우고 커서를 둔다 @param {() => Promise<string>} read 본문 HTML
 * @param {{ editor?: boolean }} [opts] editor: 사이트 에디터(Froala)로 넣는지. 넣은 HTML에 인라인 스타일이 없고 Ctrl+Z로 되돌아가는지도 본다
 *   (에디터가 없는 하네스는 execCommand로 넣어 Chrome이 스타일을 덧붙인다)
 */
async function transformBody(page, where, focus, read, { editor = false } = {}) {
  const on = await toggleTmd(page, focus);
  check(`${where}: /tmd → 마크다운 입력 모드 켬`, on.includes('켬'), on);
  await page.keyboard.type('가 **굵게** 이어');
  const b = (await until(async () => {
    const h = await read();
    return h.includes('이어') ? h : null;
  })) ?? (await read());
  check(`${where}: **굵게** → <strong>`, /<strong data-test="tmd"[^>]*>굵게<\/strong>/.test(b) && !b.includes('**'), b.slice(0, 200));
  check(`${where}: 이어 친 글자는 굵은 글씨 밖`, /<\/strong>(\s|&nbsp;)이어/.test(b), b.slice(0, 200));
  // 바로 문장부호를 쳐도 공백이 끼지 않고, 보이지 않는 글자(\u200B)가 남지 않는다
  await page.keyboard.type(' **마침**.');
  const dot = (await until(async () => {
    const h = await read();
    return h.includes('</strong>.') ? h : null;
  })) ?? (await read());
  check(`${where}: **마침**. → 굵은 글씨 바로 뒤에 마침표`, />마침<\/strong>\./.test(dot), dot.slice(0, 300));
  check(`${where}: 보이지 않는 글자가 남지 않음`, !dot.includes('\u200B'), JSON.stringify(dot.slice(0, 300)));
  if (editor) check(`${where}: 넣은 HTML에 인라인 스타일 없음 (에디터로 넣음)`, !/style=/.test(b), b.slice(0, 200));
  await page.keyboard.press('Enter');
  await page.keyboard.type('# 제목');
  const h1 = (await until(async () => {
    const h = await read();
    return /<h1[^>]*>제목/.test(h) ? h : null;
  })) ?? (await read());
  check(`${where}: 줄 처음 # → 제목 줄(h1)`, /<h1[^>]*>제목/.test(h1) && !h1.includes('# '), h1.slice(0, 300));
  // 줄에 `::: `만 치면 접기로: 커서는 제목에, 제목에서 Enter는 내용 첫 줄로, 마지막이면 뒤에 빈 줄
  await page.keyboard.press('Enter');
  await page.keyboard.type('::: 접기 제목');
  await page.keyboard.press('Enter');
  await page.keyboard.type('접은 내용');
  const d = (await until(async () => {
    const h = await read();
    return h.includes('접은 내용') ? h : null;
  })) ?? (await read());
  check(`${where}: ::: → 접기, 커서는 제목에`, /<details[^>]*data-test="tmd"[^>]*><summary>접기 제목<\/summary>/.test(d), d.slice(-300));
  // (사이트 에디터가 없는 Firefox 하네스는 친 글자 뒤에 <br>을 하나 더 둔다)
  check(`${where}: 접기 제목에서 Enter → 내용 첫 줄로`, /<\/summary><p>접은 내용(<br>)*<\/p><\/details>/.test(d), d.slice(-300));
  check(`${where}: 마지막 접기 뒤에 빈 줄`, /<\/details><p>(<br>)?<\/p>$/.test(d), d.slice(-200));
  if (editor) check(`${where}: 접기에 인라인 스타일 없음`, !/<(details|summary)[^>]*style=/.test(d), d.slice(-300));
  // 줄에 다른 글자가 있으면(커서 뒤) 바꾸지 않는다
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('뒤');
  // 커서를 '뒤' 앞으로 (테스트 Firefox에서는 ←·Home 같은 커서 이동 키가 먹지 않아 스크립트로 옮긴다)
  await page.evaluate(() => {
    const sel = getSelection();
    const n = sel?.focusNode;
    if (!sel || !n) return;
    const r = document.createRange();
    r.setStart(n, 0);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  });
  await page.keyboard.type('::: ');
  const mid = (await until(async () => {
    const h = await read();
    return /:::\s?(&nbsp;)?\s?뒤/.test(h) ? h : null;
  })) ?? (await read());
  check(`${where}: 커서 뒤에 글자가 있으면 접기로 바꾸지 않음`, /:::(\s|&nbsp;)뒤/.test(mid) && (mid.match(/<details/g) ?? []).length === 1, mid.slice(-200));
  await codeBlockExit(page, where, focus, read, { editor });
  await unwrapBack(page, where, focus, read, { editor });
  if (editor) {
    // 에디터는 Ctrl+Z를 자기 실행 취소 단계로 처리한다. 바꾼 뒤 되돌리면 친 문법이 돌아온다
    await focus();
    await page.keyboard.type('**되돌림**');
    await until(async () => ((await read()).includes('>되돌림</strong>') ? true : null));
    // 한 번에 바꾸기 전 글자(친 문법)로 돌아간다 (명령어와 달리 지운 상태로 가지 않는다)
    await undoOnce(page);
    const undone = (await until(async () => {
      const h = await read();
      return h.includes('**되돌림**') ? h : null;
    }, { timeout: 1500 })) ?? (await read());
    check(`${where}: ${firefox ? '실행 취소(에디터)' : 'Ctrl+Z'} 한 번 → 바꾸기 전 글자로`, undone.includes('**되돌림**') && !undone.includes('<strong'), undone.slice(0, 200));
  }
  // 굵게 뒤에 글자를 치지 않고 커서만 옮겨도 보이지 않는 글자가 남지 않는다 (에디터가 저장에 쓰는 html.get에도)
  await focus();
  await page.keyboard.type('앞 **떠남**');
  const left = (await until(async () => {
    const h = await read();
    return h.includes('>떠남</strong>') ? h : null;
  })) ?? (await read());
  check(`${where}: **떠남** → 커서 자리에 보이지 않는 글자를 둠`, left.includes('</strong><span>\u200B</span>'), JSON.stringify(left.slice(0, 200)));
  if (editor) {
    const got = await page.evaluate(() => /** @type {any} */ (window).editorCtx.html.get());
    check(`${where}: 에디터 html.get에 보이지 않는 글자 없음`, got.includes('>떠남</strong>') && !got.includes('\u200B'), JSON.stringify(got.slice(0, 200)));
  }
  await page.evaluate(() => {
    // 본문 칸 안의 글자만 (하네스는 data-field="body", 사이트는 에디터)
    const field = document.querySelector('[data-field="body"]') ?? document.querySelector('.fr-element');
    if (!field) return;
    const t = document.evaluate('.//text()[contains(., "앞")]', field, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    if (!t) return;
    const r = document.createRange();
    r.setStart(t, 0);
    r.collapse(true);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(r);
  });
  const gone = (await until(async () => {
    const h = await read();
    return h.includes('>떠남</strong>') && !h.includes('\u200B') ? h : null;
  }, { timeout: 1500 })) ?? (await read());
  check(`${where}: 커서가 떠나면 보이지 않는 글자를 지움`, gone.includes('>떠남</strong>') && !gone.includes('\u200B'), JSON.stringify(gone.slice(0, 200)));
  const off = await toggleTmd(page, focus);
  check(`${where}: /tmd → 끔`, off.includes('끔'), off);
  await page.keyboard.type('**그대로**');
  const plain = (await until(async () => {
    const h = await read();
    return h.includes('그대로**') ? h : null;
  })) ?? (await read());
  check(`${where}: 끈 뒤에는 바꾸지 않음`, plain.includes('**그대로**') && !plain.includes('data-test="tmd"'), plain.slice(0, 200));
}

/**
 * 지우기로 서식 풀기(deletes·unwrap): 굵은 글씨 끝에서 Backspace → `**글자*`, 이어 `*`를 치면 다시 굵게.
 * 에디터면 실행 취소 한 번에 풀기 전(굵은 글씨)으로 돌아가는지도 본다. 에디터(Froala)가 Backspace를 먼저 처리하지 않는지도 이것으로 본다
 * @param {any} page @param {string} where @param {() => Promise<void>} focus @param {() => Promise<string>} read @param {{ editor?: boolean }} opts
 */
async function unwrapBack(page, where, focus, read, { editor = false }) {
  await focus();
  await page.keyboard.type('가 **풀기**');
  await until(async () => ((await read()).includes('>풀기</strong>') ? true : null));
  await page.keyboard.press('Backspace');
  const un = (await until(async () => {
    const h = await read();
    return h.includes('**풀기*') ? h : null;
  }, { timeout: 1500 })) ?? (await read());
  check(`${where}: 굵은 글씨 끝에서 Backspace → **풀기*`, /가(\s|&nbsp;)\*\*풀기\*(<|$)/.test(un) && !un.includes('>풀기</strong>') && !un.includes('​'), JSON.stringify(un.slice(0, 200)));
  await page.keyboard.type('*');
  const again = (await until(async () => {
    const h = await read();
    return h.includes('>풀기</strong>') ? h : null;
  }, { timeout: 1500 })) ?? (await read());
  check(`${where}: 푼 뒤 * → 다시 굵은 글씨`, again.includes('>풀기</strong>') && !again.includes('**'), JSON.stringify(again.slice(0, 200)));
  if (editor) {
    await page.keyboard.press('Backspace');
    await until(async () => ((await read()).includes('**풀기*') ? true : null), { timeout: 1500 });
    await undoOnce(page);
    const undone = (await until(async () => {
      const h = await read();
      return h.includes('>풀기</strong>') ? h : null;
    }, { timeout: 1500 })) ?? (await read());
    check(`${where}: 풀고 ${firefox ? '실행 취소(에디터)' : 'Ctrl+Z'} 한 번 → 굵은 글씨로`, undone.includes('>풀기</strong>') && !undone.includes('**풀기'), JSON.stringify(undone.slice(0, 200)));
  }
}

/**
 * 코드 블록: 줄 처음 ``` → 코드 블록(pre), 그 안 빈 줄의 ``` → 코드 블록 뒤 새 줄로(exit 결과, ctx.block). 빈 코드 블록에서 나가면 코드 블록을 지운다.
 * 에디터면 실행 취소 한 번에 나가기 전(친 ```가 코드 블록 안에 있던 때)으로 돌아가는지도 본다
 * @param {any} page @param {string} where @param {() => Promise<void>} focus @param {() => Promise<string>} read @param {{ editor?: boolean }} opts
 */
async function codeBlockExit(page, where, focus, read, { editor = false }) {
  await focus();
  await page.keyboard.type('```');
  const pre = (await until(async () => {
    const h = await read();
    return /<pre[^>]*>/.test(h) && !h.includes('```') ? h : null;
  })) ?? (await read());
  check(`${where}: 줄 처음 \`\`\` → 코드 블록(pre)`, /<pre[^>]*>/.test(pre) && !pre.includes('```'), pre.slice(0, 200));
  await page.keyboard.type('줄1');
  await page.keyboard.press('Enter');
  await page.keyboard.type('줄2');
  await page.keyboard.press('Enter');
  await page.keyboard.type('```');
  const out = (await until(async () => {
    const h = await read();
    return h.includes('줄2') && !h.includes('```') ? h : null;
  })) ?? (await read());
  check(`${where}: 코드 블록 빈 줄의 \`\`\` → 지우고 코드 블록 뒤 새 줄로`, /<pre[^>]*>줄1(<br>|\n)줄2<\/pre><p[^>]*><br><\/p>/.test(out) && !out.includes('```'), JSON.stringify(out.slice(0, 300)));
  if (editor) {
    await undoOnce(page);
    const undone = (await until(async () => {
      const h = await read();
      return h.includes('```') ? h : null;
    }, { timeout: 1500 })) ?? (await read());
    check(`${where}: ${firefox ? '실행 취소(에디터)' : 'Ctrl+Z'} 한 번 → 코드 블록 안 \`\`\`로`, /<pre[^>]*>[^]*줄2(<br>|\n)```[^]*<\/pre>/.test(undone), JSON.stringify(undone.slice(0, 300)));
  } else {
    await page.keyboard.type('뒤');
    const after = (await until(async () => {
      const h = await read();
      return h.includes('뒤') ? h : null;
    })) ?? (await read());
    check(`${where}: 나간 뒤 친 글자는 코드 블록 밖 줄에`, /<\/pre><p[^>]*>뒤/.test(after), JSON.stringify(after.slice(0, 300)));
  }
  // 빈 코드 블록에서 나가면 코드 블록을 지우고 그 자리 빈 줄로
  await focus();
  await page.keyboard.type('```');
  await until(async () => (/<pre/.test(await read()) ? true : null));
  await page.keyboard.type('```');
  await until(async () => (!/<pre/.test(await read()) ? true : null));
  await page.keyboard.type('빈');
  const empty = (await until(async () => {
    const h = await read();
    return h.includes('빈') ? h : null;
  })) ?? (await read());
  check(`${where}: 빈 코드 블록에서 나가면 코드 블록을 지움`, !/<pre/.test(empty) && /<p[^>]*>빈/.test(empty) && !empty.includes('`'), JSON.stringify(empty.slice(0, 200)));
}

// ── ui (하네스 글쓰기): 실제 레이아웃·테마·키 격리 ──

/** 하네스의 칸을 비우고 포커스 @param {string} field data-field 값 */
async function focusField(page, field) {
  await page.evaluate((f) => {
    const el = /** @type {HTMLElement} */ (document.querySelector(`[data-field="${f}"]`));
    el.focus();
    if (el instanceof HTMLTextAreaElement) {
      el.value = '';
      return;
    }
    // 본문은 사이트 에디터처럼 빈 줄 하나를 두고 그 안에 커서를 둔다 (Firefox는 focus만으로는 빈 칸 안에 커서를 두지 않는다)
    el.innerHTML = '<p><br></p>';
    const r = document.createRange();
    r.setStart(/** @type {Element} */ (el.firstElementChild), 0);
    r.collapse(true);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(r);
  }, field);
}
const fieldText = (page, field) =>
  page.evaluate((f) => {
    const el = /** @type {HTMLElement} */ (document.querySelector(`[data-field="${f}"]`));
    return el instanceof HTMLTextAreaElement ? el.value : el.innerHTML;
  }, field);
const settingsOpen = (page) =>
  page.evaluate(() => {
    const d = document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('.dialog');
    return !!d && !d.closest('[hidden]');
  });

async function ui(browser) {
  const { page, logs, errors } = await openHarness(browser, /** @type {any} */ (H).write);
  try {
    check('하네스 글쓰기: 세 스크립트가 주입·연결됨', await waitConnected(logs, 0), logs.join(' / '));
    // 키가 페이지에 들어오는지 먼저 본다 (안 들어오면 뒤의 검사가 모두 실패하므로 여기서 멈춘다)
    await focusField(page, 'comment');
    await page.keyboard.type('ok');
    const typed = await fieldText(page, 'comment');
    await focusField(page, 'comment');
    if (typed !== 'ok') throw new Error(`키가 페이지에 들어오지 않는다 (받은 글자: ${JSON.stringify(typed)}). 테스트 브라우저 창의 주소창 등에 포커스가 있으면 닫고 다시 돌린다`);

    // --- 명령어 팔레트: 가운데·포커스·테마·토스트
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('/');
    check('팔레트: /로 열림', !!(await until(() => paletteState(page))));
    const pr = await rectOf(page, 'command-palette', '.palette');
    check('팔레트: 화면 안·가로 가운데', inView(pr) && Math.abs((pr.left + pr.right) / 2 - pr.vw / 2) < 2, JSON.stringify(pr));
    const focused = await page.evaluate(() => document.querySelector('[data-arca-command="command-palette"]')?.shadowRoot?.activeElement?.className ?? '');
    check('팔레트: 입력창에 포커스', /input/.test(focused), focused);
    await page.keyboard.type('tlist 사');
    const rows = await until(() => page.evaluate(() => document.querySelector('[data-arca-command="command-palette"]')?.shadowRoot?.querySelectorAll('.list [role="option"]').length ?? 0));
    check('팔레트: 후보가 보임', rows > 0, rows);
    const lightBg = (await themeOf(page, 'command-palette', '.palette')).bg;
    await clearToast(page);
    await page.keyboard.press('Enter');
    check('팔레트: Enter로 실행하면 닫힘', await until(async () => (await paletteState(page)) === null));
    const toast = await until(() => page.evaluate(() => {
      const box = document.querySelector('[data-arca-command="toast"]')?.shadowRoot?.querySelector('.toast');
      return box?.textContent && getComputedStyle(box).opacity === '1' ? box.textContent : null;
    }));
    check('토스트: 실행 결과가 보임', toast === 'tlist: 사과', toast);
    const tr = await rectOf(page, 'toast', '.toast');
    check('토스트: 화면 아래 가운데', inView(tr) && tr.bottom > tr.vh / 2 && Math.abs((tr.left + tr.right) / 2 - tr.vw / 2) < 2, JSON.stringify(tr));

    // 어두운 테마로 열고, 열린 동안 사이트 테마를 따라간다
    await setSiteDark(page, true);
    await page.keyboard.press('/');
    await until(() => paletteState(page));
    const dark = await until(async () => {
      const t = await themeOf(page, 'command-palette', '.palette');
      return t.theme === 'dark' ? t : null;
    }) ?? (await themeOf(page, 'command-palette', '.palette'));
    check('팔레트: 어두운 사이트에서 열면 어두운 색', dark.theme === 'dark' && !!lightBg && dark.bg !== lightBg, JSON.stringify({ lightBg, dark }));
    await setSiteDark(page, false);
    const back = await until(async () => {
      const t = await themeOf(page, 'command-palette', '.palette');
      return t.theme === 'light' ? t : null;
    });
    check('팔레트: 열린 동안 사이트 테마를 따라감', back?.bg === lightBg, JSON.stringify(back));
    await page.keyboard.press('Escape');
    check('팔레트: Esc로 닫힘', await until(async () => (await paletteState(page)) === null));

    // --- 입력 필드 피커: 커서 아래, 아래쪽 칸에서는 위로
    await focusField(page, 'comment');
    await page.keyboard.type('/tlist 사');
    const p1 = await pickerUntil(page, (p) => p.items.length > 0);
    const fr = await page.$eval('[data-field="comment"]', (e) => e.getBoundingClientRect().toJSON());
    const kr = await settled(() => rectOf(page, 'command-list', '.picker'));
    check('피커(댓글창): 목록이 칸 아래·화면 안', p1.layout === 'list' && inView(kr) && kr.top >= fr.top && kr.left >= fr.left - 1, JSON.stringify({ kr, fr }));
    await page.keyboard.press('Enter');
    check('피커(댓글창): 고르면 글자로', (await until(async () => ((await fieldText(page, 'comment')).includes('사과') ? true : null))) === true, await fieldText(page, 'comment'));
    await closePicker(page);

    await focusField(page, 'bottom');
    await page.keyboard.type('/tlist');
    await pickerUntil(page, (p) => p.items.length > 0);
    const br = await page.$eval('[data-field="bottom"]', (e) => e.getBoundingClientRect().toJSON());
    // 후보는 브리지를 거쳐 늦게 오고, 온 뒤에 크기에 맞춰 자리를 다시 잡는다
    const kb = await settled(() => rectOf(page, 'command-list', '.picker'));
    check('피커(아래쪽 칸): 공간이 없으면 칸 위로 뒤집힘', inView(kb) && kb.bottom <= br.top + 30, JSON.stringify({ kb, br }));
    await closePicker(page);
    await focusField(page, 'bottom');

    // --- 그리드(본문 contenteditable): 칸이 줄마다 여럿·후보 이미지(샌드박스를 넘은 Blob)·검색창
    await focusField(page, 'body');
    await page.keyboard.type('/tgrid');
    await pickerUntil(page, (p) => p.open);
    await page.keyboard.press('Enter');
    const g = await pickerUntil(page, (p) => p.layout === 'grid' && p.items.length === 8 && p.canvases > 0);
    check('그리드: 8칸이 여러 줄보다 적은 줄에 (가로로 놓임)', g.layout === 'grid' && g.items.length === 8 && g.rows < g.items.length, JSON.stringify({ ...g, items: g.items.length }));
    check('그리드: 후보 이미지(canvas)', g.canvases > 0, g.canvases);
    check('그리드: 화면 안', inView(await rectOf(page, 'command-list', '.picker')));
    await page.keyboard.type('딸');
    const g2 = await pickerUntil(page, (p) => p.items.length === 1);
    check('그리드: 검색창에 친 글자로 거름', g2.items.length === 1, JSON.stringify(g2.items));
    await page.keyboard.press('Enter');
    const body = await until(async () => ((await fieldText(page, 'body')).includes('딸기') ? fieldText(page, 'body') : null));
    check('그리드: 고르면 본문에', !!body && !body.includes('/tgrid'), body ?? (await fieldText(page, 'body')));
    await closePicker(page);
    await focusField(page, 'body');

    // --- 입력 변환 (/tmd): 본문(브라우저의 contenteditable)·댓글창. 사이트 에디터(Froala)에서는 smoke가 본다
    await transformBody(page, '입력 변환(본문)', () => focusField(page, 'body'), () => fieldText(page, 'body'));
    await toggleTmd(page, () => focusField(page, 'comment'));
    await page.keyboard.type('**a** b');
    const tc = await until(async () => ((await fieldText(page, 'comment')).endsWith('b') ? fieldText(page, 'comment') : null));
    check('입력 변환(댓글창): **a** → [a] (글자)', tc === '[a] b', JSON.stringify(tc));
    await toggleTmd(page, () => focusField(page, 'comment'));
    await focusField(page, 'comment');
    await focusField(page, 'body');
    await page.evaluate(() => document.activeElement?.blur());

    // --- 설정 화면: 대화상자·드롭다운·좁은 창
    await openSettingsMsg(page, A.id);
    check('설정 화면: 열림', await until(() => settingsOpen(page)));
    check('설정 화면: 대화상자가 화면 안', inView(await rectOf(page, 'settings-panel', '.dialog')), JSON.stringify(await rectOf(page, 'settings-panel', '.dialog')));
    await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('.picker-button'))?.focus());
    await page.keyboard.press('ArrowDown');
    const menu = await until(() => rectOf(page, 'settings-panel', '.script-menu'), { timeout: 1500 });
    check('설정 화면: 드롭다운이 화면 안', inView(menu), JSON.stringify(menu));
    await page.keyboard.press('Escape');
    await until(async () => !(await rectOf(page, 'settings-panel', '.script-menu')), { timeout: 1000 });
    for (const [w, h] of [[800, 600], [480, 640]]) {
      await page.setViewport({ width: w, height: h });
      await sleep(100);
      const d = await rectOf(page, 'settings-panel', '.dialog');
      const overflow = await page.evaluate(() => {
        const root = document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot;
        // 가로로 넘쳐 잘리는 칸 (스크롤바 없이 넘치는 글자 등). 좁은 창의 탭 목록(.nav)처럼 가로 스크롤로 만든 칸은 넘쳐도 된다
        return [...(root?.querySelectorAll('.dialog, .detail, .nav') ?? [])]
          .filter((el) => el.scrollWidth > el.clientWidth + 1 && !['auto', 'scroll'].includes(getComputedStyle(el).overflowX))
          .map((el) => el.className);
      });
      check(`설정 화면: ${w}×${h} 창에서도 화면 안·가로로 넘치지 않음`, inView(d) && overflow.length === 0, JSON.stringify({ d, overflow }));
    }
    await page.setViewport({ width: 1280, height: 800 });
    await page.keyboard.press('Escape');
    check('설정 화면: Esc로 닫힘', await until(async () => !(await settingsOpen(page))));

    // --- 키 격리·오류
    const leaked = await page.evaluate(() => window.__harness.leaks.slice());
    check('화면 안에서 친 키가 페이지(document capture)에 닿지 않음 (stopKeyLeaks)', leaked.length === 0, JSON.stringify(leaked.slice(0, 5)));
    const errs = [...errors, ...errorLogs(logs)];
    check('스크립트 오류 없음', errs.length === 0, errs.join(' / '));
  } finally {
    await closeTab(browser, page);
  }
}

// ── basic (하네스 글 목록): 샌드박스를 넘는 연결·host.js의 서비스 ──

async function basic(browser) {
  const { page, logs, errors } = await openHarness(browser, /** @type {any} */ (H).list);
  try {
    check('세 스크립트가 이어짐', await waitConnected(logs, 0), logs.join(' / '));
    const names = await paletteNames(page);
    // 팔레트의 목록·거르기, 설정 화면의 목록·켜고 끄기·보기 전환은 유닛 테스트(palette·panel·bridge-proxy)가 본다.
    // 여기서는 두 스크립트가 샌드박스를 넘어 등록·호출되는지만
    check('명령어 팔레트: 두 스크립트의 명령어와 /settings', ['/settings', '/tlist', '/thost', '/tpanel', '/tb', '/tbl'].every((n) => names.includes(n)), names.join(' '));

    const st = await runForToast(page, 'thost 상태');
    check('팔레트 /thost 상태 → 연결·페이지·호스트 서비스', st.includes('ready · list') && st.includes('upload'), st);
    const sum = await runForToast(page, 'tbl 3 4');
    check('라이브러리: B가 A의 함수를 아카커맨드를 거쳐 호출', sum.includes('tbl: 합 7'), sum);

    // 화면 동작은 유닛 테스트(settings/panel.test.js), 레이아웃은 ui가 본다. 여기서는 host.js가 넘긴 새 버전 확인(GM_xmlhttpRequest → GitHub)만
    await readInfo(page);
    await clickSettings(page, '[data-update-check]');
    const upd = await until(async () => {
      const r = await readSettings(page);
      return r && /최신 버전 \(v[\d.]+\)|새 버전 v[\d.]+/.test(r.detail) ? r : null;
    }, { timeout: 10000 });
    check('정보 보기: 새 버전 확인 (GitHub 최신 Release와 견줌)', !!upd, upd?.detail ?? (await readSettings(page))?.detail);
    await closeSettings(page);

    // 기능의 화면: 사이트 테마로 열고, 열린 동안 테마를 따라간다
    await setSiteDark(page, true);
    await paletteRun(page, 'tpanel');
    const panel = await until(() => page.evaluate(() => {
      const h = /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="test-panel"]'));
      return h?.shadowRoot?.textContent?.includes('ready') ? { theme: h.dataset.theme } : null;
    }), { timeout: 3000 });
    check('팔레트 /tpanel → 기능의 화면 (사이트 테마·호스트 속성)', panel?.theme === 'dark', JSON.stringify(panel));
    // 기능도 아카커맨드와 같은 키 안내(KEY_HINT_CSS·renderKeyHint)를 쓴다
    const hint = await page.evaluate(() => {
      const keys = [...(document.querySelector('[data-arca-command="test-panel"]')?.shadowRoot?.querySelectorAll('.hint kbd') ?? [])];
      return { keys: keys.map((k) => k.textContent), border: keys[0] ? getComputedStyle(keys[0]).borderBottomWidth : '' };
    });
    check('기능의 화면: 키 안내가 키 모양 (renderKeyHint)', hint.keys.join() === 'Enter,Esc' && hint.border === '2px', JSON.stringify(hint));
    await setSiteDark(page, false);
    const after = await until(() => page.evaluate(() => {
      const h = /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="test-panel"]'));
      return h?.dataset.theme === 'light' ? 'light' : null;
    }), { timeout: 3000 });
    check('열린 화면이 사이트 테마를 따라감', after === 'light', after);

    const errs = [...errors, ...errorLogs(logs)];
    check('스크립트 오류 없음', errs.length === 0, errs.join(' / '));
  } finally {
    await closeTab(browser, page);
  }
}

// ── scenarios (하네스 글 목록): 안내 배너·호환 ──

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
      retry: root?.querySelector('.retry')?.textContent ?? '',
    };
  });
/**
 * 안내 배너에 두 스크립트(A·B)가 다 들어올 때까지 기다린다. 스크립트마다 자기가 뜬 때부터 대기 시간을 세고 줄을 더하므로,
 * 배너가 뜬 직후에는 먼저 뜬 스크립트의 줄만 있을 수 있다. 끝내 다 들어오지 않으면 마지막 모양을 돌려준다.
 */
async function noticeBoth(page) {
  const both = await until(async () => {
    const x = await notice(page);
    return x.entries.includes(A.name) && x.entries.includes(B.name) ? x : null;
  }, { timeout: CLIENT_NOTICE_MS + 6000 });
  return both ?? (await notice(page));
}
/** 안내 배너 수가 n이 될 때까지 (뜨는 것은 대기 시간이 지나야 하므로 넉넉히) */
const noticeCount = (page, n, timeout = CLIENT_NOTICE_MS + 6000) => until(async () => (await notice(page)).count === n, { timeout });

async function scenarios(browser) {
  const { page, logs } = await openHarness(browser, /** @type {any} */ (H).list);
  let from = 0;
  const run = async (title, gates) => {
    await setGates(page, gates);
    from = logs.length;
    await page.reload({ waitUntil: 'domcontentloaded' });
    console.log(`--- ${title}`);
  };
  try {
    // 배너의 판단(닫기·다시 보지 않기·지연 로드·버전 불일치 문구)은 유닛 테스트(notice.test.js), 연결·지연 로드는 bridge-connect.test.js가 본다.
    // 여기서는 실제 샌드박스의 두 스크립트가 페이지 DOM으로 배너 하나를 함께 쓰는지와 host.js의 알림만 본다.

    // 1. 아카커맨드 없음: 두 스크립트가 배너 하나에 줄을 더한다
    await run('아카커맨드 없음', { 'arca-command': 'off' });
    const n1 = await noticeBoth(page);
    check('안내 배너 하나: 두 스크립트, 스크립트 이름 없는 아카커맨드 설치 카드', n1.count === 1 && n1.solo && n1.entries.length === 2 && n1.text.includes('아카커맨드를 설치') && n1.install, JSON.stringify(n1));

    // 2. 아카커맨드가 답했는데 이어지지 못함: ask에 답하지만 ready를 보내지 않는 아카커맨드를 페이지에서 모킹.
    //    목록 카드의 연결하지 못함 줄과 [다시 연결]을 누르면 두 스크립트가 다시 찾는지(hello를 다시 보내는지) 본다
    await run('아카커맨드가 답했는데 이어지지 못함', { 'arca-command': 'off' });
    await page.evaluate((p) => {
      const fake = (to) => window.dispatchEvent(new CustomEvent('arca-command:compat', { detail: JSON.stringify({ t: 'announce', role: 'host', id: 'silent', name: '아카커맨드', version: '0.0.0', p, ...(to ? { to } : { ask: true }) }) }));
      const w = /** @type {any} */ (window);
      w.__hellos = 0;
      window.addEventListener('arca-command:compat', (e) => {
        const m = JSON.parse(/** @type {CustomEvent} */ (e).detail);
        if (m.role === 'client' && m.ask) fake(m.id);
      });
      window.addEventListener('arca-command:host', (e) => {
        try {
          if (JSON.parse(/** @type {CustomEvent} */ (e).detail).t === 'hello') w.__hellos++;
        } catch {}
      });
      fake();
    }, PROTOCOL);
    const n2 = await noticeBoth(page);
    check('연결하지 못함: 두 스크립트가 목록 카드에 [다시 연결] 줄', n2.count === 1 && !n2.solo && n2.rows === 2 && n2.text.includes('연결하지 못함') && n2.retry === '다시 연결' && !n2.install, JSON.stringify(n2));
    const hellosBefore = await page.evaluate(() => /** @type {any} */ (window).__hellos);
    await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command-notice]')?.shadowRoot?.querySelector('.retry'))?.click());
    const retried = await until(async () => (await page.evaluate(() => /** @type {any} */ (window).__hellos)) >= hellosBefore + 2, { timeout: 3000 });
    const busy = (await notice(page)).retry;
    check('[다시 연결]: 두 스크립트가 hello를 다시 보내고 버튼을 잠깐 막는다', !!retried && busy === '연결 중…', JSON.stringify({ hellosBefore, busy }));

    // 3. 프로토콜 버전이 다른 스크립트가 호환 층에 announce (페이지에서 모킹): host.js가 연결한 알림 (정보 보기는 유닛 테스트)
    await run('프로토콜 버전이 다른 클라이언트', {});
    await waitConnected(logs, from);
    const toast3 = await toastAfter(page, () =>
      page.evaluate(() =>
        window.dispatchEvent(new CustomEvent('arca-command:compat', { detail: JSON.stringify({ t: 'announce', role: 'client', id: 'old#1', name: '옛스크립트', version: '9.9', p: 99, ask: true }) })),
      ),
    );
    check('아카커맨드가 알림으로 안내', toast3.includes('옛스크립트') && toast3.includes('아카커맨드를 업데이트'), toast3);
  } finally {
    await closeTab(browser, page);
  }
}

// ── library (하네스 글 목록): 라이브러리 제공·구독·HMR·안내 배너 ──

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

/** 페이지 localStorage의 디버그 값 (아카커맨드: 숨길 기능, 테스트 A: 제공할 버전) */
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
  const { page, logs } = await openHarness(browser, /** @type {any} */ (H).list);
  let from = 0;
  const load = async (title, { gates = {}, hide, version } = {}) => {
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

    // 7. 옛 아카커맨드 모킹 (ready의 services에 provide가 없음): 라이브러리 배너는 그리지 않는다
    // (클라이언트 배너의 "아카커맨드가 옛 버전"은 notice.test.js, 명령어가 그대로인 것은 bridge 유닛 테스트가 본다)
    await load('옛 아카커맨드', { hide: 'provide' });
    await waitConnected(logs, from);
    await sleep(LIBRARY_NOTICE_MS + 500);
    check('옛 아카커맨드는 라이브러리 배너를 그리지 않음', !(await libNotice(page)).shown);

    const errs = errorLogs(logs, /\(provide\)/);
    check('라이브러리 테스트 중 스크립트 오류 로그 없음', errs.length === 0, errs.join(' / '));
  } finally {
    if (libraryOff) await setLibraryProvided(page, logs, true).catch(() => {});
    await setLibraryDebug(page, {}).catch(() => {});
    await closeTab(browser, page);
  }
}

// ── smoke (실제 아카라이브): 사이트가 바뀌면 깨지는 것 ──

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

/** 본문 에디터의 실행 취소 한 번. 테스트 Firefox에서는 Ctrl+Z가 에디터에 닿지 않아(그냥 친 글자도 되돌아가지 않는다) 에디터의 실행 취소를 직접 부른다 */
async function undoOnce(page) {
  if (firefox) {
    await page.evaluate(() => /** @type {any} */ (window).editorCtx.undo.run());
    return;
  }
  await page.keyboard.down('Control');
  await page.keyboard.press('z');
  await page.keyboard.up('Control');
}

async function smoke(browser) {
  const page = await openPage(browser);
  handleDialogs(page);
  const logs = collectLogs(page);
  try {
    // --- 글 목록: 실제 아카라이브에 세 스크립트가 주입·연결되는지, 사이트 테마를 읽는지 (site/theme.js)
    let from = logs.length;
    await page.goto(SITE_LIST, { waitUntil: 'domcontentloaded' });
    await setGates(page, {});
    check('세 스크립트가 이어짐', await waitConnected(logs, from), logs.join(' / '));
    await paletteRun(page, 'tpanel');
    const panel = await until(() => page.evaluate(() => {
      const h = document.querySelector('[data-arca-command="test-panel"]');
      const dark = document.documentElement.classList.contains('theme-dark');
      return h?.shadowRoot?.textContent?.includes('ready') ? { theme: /** @type {HTMLElement} */ (h).dataset.theme, dark } : null;
    }), { timeout: 3000 });
    check('기능의 화면이 사이트 테마로 열림', !!panel && panel.theme === (panel.dark ? 'dark' : 'light'), JSON.stringify(panel));

    // --- 글쓰기 본문 (에디터 Froala: site/fields.js·editor.js·upload.js)
    from = logs.length;
    await page.goto(`${SITE_LIST}/write`, { waitUntil: 'domcontentloaded' });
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
      // write.html은 에디터로 넣는다 (config.insertRich): 이어 친 글자는 넣은 요소 밖에, Chrome의 인라인 스타일은 붙지 않는다
      await page.keyboard.type('가 /tlist 사');
      await pickerUntil(page, (p) => p.items.some((o) => o.includes('사과')));
      await page.keyboard.press('Enter');
      const h2 = await bodyUntil(page, (h) => (h.match(/data-test="tlist"/g) ?? []).length === 2);
      check('write.html 뒤에 친 글자는 넣은 요소 밖', /<\/b>(&nbsp;|\s)가/.test(h2), h2.slice(0, 300));
      check('줄 중간의 write.html → 인라인 스타일 없음', (h2.match(/data-test="tlist"/g) ?? []).length === 2 && !/style=/.test(h2), h2.slice(0, 300));
      // 명령어 결과는 실행 취소 한 번에 명령어를 치기 전으로, 한 번 더 하면 명령어 글자가 있던 때로 돌아간다
      await clearBody(page);
      await page.keyboard.type('앞 /tlist 사');
      await pickerUntil(page, (p) => p.items.some((o) => o.includes('사과')));
      await page.keyboard.press('Enter');
      await bodyUntil(page, (h) => h.includes('data-test="tlist"'));
      await undoOnce(page);
      const u1 = await bodyUntil(page, (h) => !h.includes('tlist'), 1500);
      check(`명령어 결과 ${firefox ? '실행 취소(에디터)' : 'Ctrl+Z'} 한 번 → 명령어를 치기 전으로`, u1.includes('앞') && !u1.includes('tlist'), u1.slice(0, 200));
      await undoOnce(page);
      const u2 = await bodyUntil(page, (h) => h.includes('/tlist 사'), 1500);
      check('한 번 더 → 명령어 글자가 있던 때로', u2.includes('/tlist 사') && !u2.includes('data-test'), u2.slice(0, 200));
      await closePicker(page);
      await clearBody(page);

      // 후보 이미지: 사이트 CSP 아래에서도 그려지는지 (그리드 모양은 ui가 본다)
      await page.keyboard.type('/tgrid');
      await pickerUntil(page, (p) => p.open);
      await page.keyboard.press('Enter');
      const g1 = await pickerUntil(page, (p) => p.canvases > 0);
      check('후보 이미지(picture) → canvas', g1.canvases > 0, g1.canvases);
      // Esc로 닫은 그리드는 명령어 글자를 남긴다
      await closePicker(page);
      await clearBody(page);

      // 키 흐름·결과 값은 유닛 테스트(field/field.test.js, 댓글창)가 본다. 에디터 본문에서만 도는 지우기(빈 줄의 <br> 되살리기)만
      await page.keyboard.type('/tresult 지우기');
      await pickerUntil(page, (p) => p.items.length > 0);
      await page.keyboard.press('Enter');
      const h3 = await bodyUntil(page, (h) => !h.includes('/tresult'));
      check('본문 remove → 명령어 글자 지우고 빈 줄은 이어 쓸 수 있게', !h3.includes('/tresult') && /<br>/.test(h3), h3.slice(0, 200));
      await clearBody(page);

      // 입력 필드 직접 다루기(에디터의 insertHtml)·두 번째 스크립트
      await page.keyboard.type('/ttarget');
      await pickerUntil(page, (p) => p.open);
      await page.keyboard.press('Enter');
      const t1 = await bodyUntil(page, (h) => h.includes('data-test="ttarget"') && !h.includes('/ttarget'));
      check('/ttarget → target().remove + insertHtml', t1.includes('data-test="ttarget"') && !t1.includes('/ttarget'), t1.slice(0, 200));
      await page.keyboard.type(' /tb');
      await pickerUntil(page, (p) => p.open);
      await page.keyboard.press('Enter');
      check('/tb (두 번째 스크립트) → 본문에', (await bodyUntil(page, (h) => h.includes('data-test="tb"'))).includes('data-test="tb"'));

      // 입력 변환 (/tmd): 사이트 에디터에서 굵은 글씨·제목 줄 바꾸기
      await transformBody(page, '입력 변환(본문 에디터)', () => clearBody(page), () => bodyHtml(page), { editor: true });
      await clearBody(page);

      // 이미지 업로드 (테스트 브라우저는 아카라이브 쓰기 요청을 막으므로 "올리지 못함"까지 온다)
      await page.keyboard.type(' /tupload');
      await pickerUntil(page, (p) => p.open);
      const up = await toastAfter(page, () => page.keyboard.press('Enter'), { timeout: 8000, cond: (t) => /tupload: (올림|올리지 못함)/.test(t) });
      check('/tupload → upload 호출·결과 알림', /tupload: (올림|올리지 못함)/.test(up), up);

      await page.$eval('.fr-element', (e) => (e.innerHTML = '<p><br></p>'));
    }

    // /tupload의 "올리지 못함"은 테스트 브라우저가 막아서 생기는 기대한 결과다
    const errs = errorLogs(logs, /tupload: 올리지 못함/);
    check('스크립트 오류 로그 없음', errs.length === 0, errs.join(' / '));
  } finally {
    await setGates(page, {}).catch(() => {});
    await releasePage(browser, page);
  }
}

const started = Date.now();
const harnessNeeded = HARNESS_SUITES.some(wants);
const harness = harnessNeeded ? await startHarness() : null;
H = harness;
try {
  if (harness) console.log(`하네스: ${harness.origin} (${firefox ? 'firefox' : 'chrome'}, 묶음: ${what})`);
  await withBrowser(async (browser) => {
    const timed = async (name, fn) => {
      const t = Date.now();
      await fn();
      console.log(`(${name} ${Math.round((Date.now() - t) / 1000)}초)`);
    };
    if (wants('ui')) await timed('ui', () => ui(browser));
    if (wants('basic')) await timed('basic', () => basic(browser));
    if (wants('scenarios')) await timed('scenarios', () => scenarios(browser));
    if (wants('library')) await timed('library', () => library(browser));
    if (wants('smoke')) {
      const finder = await openPage(browser);
      SITE_LIST = await findTestChannel(finder);
      console.log(`테스트 채널: ${SITE_LIST}`);
      await releasePage(browser, finder);
      await timed('smoke', () => smoke(browser));
    }
  });
} finally {
  await harness?.close();
}
console.log(`${fails ? `실패 ${fails}` : '모두 통과'} (${Math.round((Date.now() - started) / 1000)}초)`);
process.exitCode = fails ? 1 : 0;
