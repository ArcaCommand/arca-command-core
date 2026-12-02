// 페이지 로드 없는 UI 테스트. 아카라이브 페이지·Tampermonkey·테스트 서버(`pnpm dev:test`) 없이,
// 이 스크립트가 띄운 Vite 서버의 빈 페이지(tools/browser/ui/)에 엔진 화면(팔레트·피커·설정 화면·토스트)을 바로 띄워 실제 브라우저에서 본다.
//   node tools/browser/ui-check.mjs [--firefox]
// 보는 것: 화면이 화면 안에 놓이는지(팔레트 가운데·피커 위치와 위로 뒤집기·그리드 칸·설정 화면과 드롭다운·좁은 창·토스트),
//          사이트 테마를 따라가는지, Shadow DOM 안에서 친 키가 페이지로 새지 않는지(stopKeyLeaks), 스크립트 오류가 없는지.
// `$`(GM API)는 tools/browser/ui/gm.js(메모리 값·네트워크 없는 GM_xmlhttpRequest)로 바뀐다.
// 판단·키 흐름은 유닛 테스트가 보고, 사이트·샌드박스·스크립트 사이 연결은 `browser:test`(smoke 등)가 본다.
// 사이트에 가지 않으므로 봇 검사·사이트 쓰기 걱정이 없고 몇 초면 끝난다. 브라우저는 닫지 않는다.
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { USER_PORTS } from '../scripts.mjs';
import { ignoreBrokenPipe, openPage, pickBrowser, releasePage } from './profiles.mjs';

ignoreBrokenPipe();
const { mod, firefox } = await pickBrowser();
const { withBrowser } = mod;

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const UI_DIR = path.join(REPO, 'tools', 'browser', 'ui');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'OK ' : 'FAIL'} ${name}${extra ? ` — ${String(extra).slice(0, 300)}` : ''}`);
  if (!ok) fails++;
};
/** @template T @param {() => Promise<T> | T} fn @returns {Promise<T>} */
async function until(fn, { timeout = 3000, every = 50 } = {}) {
  const end = Date.now() + timeout;
  let v = await fn();
  while (!v && Date.now() < end) {
    await sleep(every);
    v = await fn();
  }
  return v;
}

/** 3250부터 빈 포트 (dev:test가 3201부터 쓰므로 떨어뜨려 두고, 사용자 포트는 건너뛴다) */
async function freePort() {
  const isFree = (port) =>
    new Promise((resolve) => {
      const s = net.createServer();
      s.once('error', () => resolve(false));
      s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
    });
  for (let p = 3250; p <= 3299; p++) if (!USER_PORTS.includes(p) && (await isFree(p))) return p;
  throw new Error('3250~3299에 빈 포트가 없다');
}

// ── 페이지에서 읽는 것 ──

/** 화면 이름의 섀도 루트 안 요소의 위치·보이는지 */
const rectOf = (page, host, selector) =>
  page.evaluate((h, sel) => {
    const el = /** @type {HTMLElement | null} */ (document.querySelector(`[data-arca-command="${h}"]`)?.shadowRoot?.querySelector(sel));
    if (!el || el.closest('[hidden]')) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, left: r.left, bottom: r.bottom, right: r.right, width: r.width, height: r.height, vw: innerWidth, vh: innerHeight };
  }, host, selector);
/** @param {{ top: number, left: number, bottom: number, right: number, width: number, height: number, vw: number, vh: number } | null} r */
const inView = (r) => !!r && r.width > 0 && r.height > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= r.vh + 0.5 && r.right <= r.vw + 0.5;

const paletteOpen = (page) =>
  page.evaluate(() => {
    const p = /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="command-palette"]')?.shadowRoot?.querySelector('.palette'));
    return !!p && !p.hidden;
  });
const picker = (page) =>
  page.evaluate(() => {
    const p = /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="command-list"]')?.shadowRoot?.querySelector('.picker'));
    if (!p || p.hidden) return { open: false, layout: null, items: 0, rows: 0, canvases: 0 };
    const opts = [...p.querySelectorAll('[role="option"]')];
    return {
      open: true,
      layout: p.dataset.layout,
      items: opts.length,
      // 그리드면 한 줄에 여러 칸이 놓인다
      rows: new Set(opts.map((o) => Math.round(o.getBoundingClientRect().top))).size,
      canvases: p.querySelectorAll('canvas').length,
    };
  });
const pickerUntil = (page, cond) => until(async () => {
  const p = await picker(page);
  return cond(p) ? p : null;
}).then(async (p) => p ?? picker(page));
/** 화면 호스트의 data-theme과 안쪽 요소의 배경색 */
const themeOf = (page, host, selector) =>
  page.evaluate((h, sel) => {
    const el = /** @type {HTMLElement | null} */ (document.querySelector(`[data-arca-command="${h}"]`));
    const inner = el?.shadowRoot?.querySelector(sel);
    return { theme: el?.dataset.theme ?? null, bg: inner ? getComputedStyle(inner).backgroundColor : null };
  }, host, selector);
const settingsOpen = (page) =>
  page.evaluate(() => {
    const d = document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('.dialog');
    return !!d && !d.closest('[hidden]');
  });
const leaks = (page) => page.evaluate(() => window.__ui.leaks.slice());

/** 칸을 비우고 포커스 @param {string} field data-field 값 */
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
async function escUntilClosed(page) {
  for (let i = 0; i < 3 && (await picker(page)).open; i++) {
    await page.keyboard.press('Escape');
    await until(async () => !(await picker(page)).open, { timeout: 500 });
  }
}

// ── 테스트 ──

async function run(page, url) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    // 테스트 프로필의 다른 유저스크립트(다른 프로젝트의 개발 스크립트 등)가 이 페이지에 주입하다 난 오류는 빼고, 하네스 주소에서 난 것만 센다
    const at = m.location()?.url ?? '';
    if (m.type() === 'error' && (!at || at.startsWith(url))) errors.push(`${m.text()}${at ? ` (${at})` : ''}`);
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  // Firefox는 빈 탭(특권 페이지)에서 창 크기를 못 바꾸므로 하네스로 간 뒤에 정한다
  await page.setViewport({ width: 1280, height: 800 });
  // 주소창 등 브라우저 화면에 포커스가 남아 있으면 Chrome이 키를 페이지로 보내지 않는다
  await page.bringToFront();
  check('하네스 페이지가 뜸', !!(await until(() => page.evaluate(() => window.__ui?.ready === true), { timeout: 10000 })), errors.join(' / '));
  // 키가 페이지에 들어오는지 먼저 본다 (안 들어오면 뒤의 검사가 모두 실패하므로 여기서 멈춘다)
  await focusField(page, 'comment');
  await page.keyboard.type('ok');
  const typed = await fieldText(page, 'comment');
  await focusField(page, 'comment');
  if (typed !== 'ok') throw new Error(`키가 페이지에 들어오지 않는다 (받은 글자: ${JSON.stringify(typed)}). 테스트 브라우저 창의 주소창 등에 포커스가 있으면 닫고 다시 돌린다`);

  // --- 명령어 팔레트: 가운데·포커스·테마·토스트
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('/');
  check('팔레트: /로 열림', await until(() => paletteOpen(page)));
  const pr = await rectOf(page, 'command-palette', '.palette');
  check('팔레트: 화면 안·가로 가운데', inView(pr) && Math.abs((pr.left + pr.right) / 2 - pr.vw / 2) < 2, JSON.stringify(pr));
  const focused = await page.evaluate(() => document.querySelector('[data-arca-command="command-palette"]')?.shadowRoot?.activeElement?.className ?? '');
  check('팔레트: 입력창에 포커스', /input/.test(focused), focused);
  await page.keyboard.type('tlist 사');
  const rows = await until(() => page.evaluate(() => document.querySelector('[data-arca-command="command-palette"]')?.shadowRoot?.querySelectorAll('.list [role="option"]').length ?? 0));
  check('팔레트: 후보가 보임', rows > 0, rows);
  const lightBg = (await themeOf(page, 'command-palette', '.palette')).bg;
  await page.keyboard.press('Enter');
  check('팔레트: Enter로 실행하면 닫힘', await until(async () => !(await paletteOpen(page))));
  const toast = await until(() => page.evaluate(() => {
    const box = document.querySelector('[data-arca-command="toast"]')?.shadowRoot?.querySelector('.toast');
    return box && getComputedStyle(box).opacity === '1' ? box.textContent : null;
  }));
  check('토스트: 실행 결과가 보임', toast === 'tlist: 사과', toast);
  const tr = await rectOf(page, 'toast', '.toast');
  check('토스트: 화면 아래 가운데', inView(tr) && tr.bottom > tr.vh / 2 && Math.abs((tr.left + tr.right) / 2 - tr.vw / 2) < 2, JSON.stringify(tr));

  // 어두운 테마로 열고, 열린 동안 사이트 테마를 따라간다
  await page.evaluate(() => window.__ui.setDark(true));
  await page.keyboard.press('/');
  await until(() => paletteOpen(page));
  const dark = await themeOf(page, 'command-palette', '.palette');
  check('팔레트: 어두운 사이트에서 열면 어두운 색', dark.theme === 'dark' && !!lightBg && dark.bg !== lightBg, JSON.stringify({ lightBg, dark }));
  await page.evaluate(() => window.__ui.setDark(false));
  const back = await until(async () => {
    const t = await themeOf(page, 'command-palette', '.palette');
    return t.theme === 'light' ? t : null;
  });
  check('팔레트: 열린 동안 사이트 테마를 따라감', back?.bg === lightBg, JSON.stringify(back));
  await page.keyboard.press('Escape');
  check('팔레트: Esc로 닫힘', await until(async () => !(await paletteOpen(page))));

  // --- 입력 필드 피커: 커서 아래, 아래쪽 칸에서는 위로
  await focusField(page, 'comment');
  await page.keyboard.type('/tlist 사');
  const p1 = await pickerUntil(page, (p) => p.items > 0);
  const fr = await page.$eval('[data-field="comment"]', (e) => e.getBoundingClientRect().toJSON());
  const kr = await rectOf(page, 'command-list', '.picker');
  check('피커(댓글창): 목록이 칸 아래·화면 안', p1.layout === 'list' && inView(kr) && kr.top >= fr.top && kr.left >= fr.left - 1, JSON.stringify({ kr, fr }));
  await page.keyboard.press('Enter');
  check('피커(댓글창): 고르면 글자로', (await until(async () => ((await fieldText(page, 'comment')).includes('사과') ? true : null))) === true, await fieldText(page, 'comment'));
  await escUntilClosed(page);

  await focusField(page, 'bottom');
  await page.keyboard.type('/tlist');
  await pickerUntil(page, (p) => p.items > 0);
  const br = await page.$eval('[data-field="bottom"]', (e) => e.getBoundingClientRect().toJSON());
  const kb = await rectOf(page, 'command-list', '.picker');
  check('피커(아래쪽 칸): 공간이 없으면 칸 위로 뒤집힘', inView(kb) && kb.bottom <= br.top + 30, JSON.stringify({ kb, br }));
  await escUntilClosed(page);
  await focusField(page, 'bottom');

  // --- 그리드(본문 contenteditable): 칸이 줄마다 여럿·후보 이미지·검색창 키가 새지 않음
  await focusField(page, 'body');
  await page.keyboard.type('/tgrid');
  await pickerUntil(page, (p) => p.open);
  await page.keyboard.press('Enter');
  const g = await pickerUntil(page, (p) => p.layout === 'grid' && p.items === 8 && p.canvases > 0);
  check('그리드: 8칸이 여러 줄보다 적은 줄에 (가로로 놓임)', g.layout === 'grid' && g.items === 8 && g.rows < g.items, JSON.stringify(g));
  check('그리드: 후보 이미지(canvas)', g.canvases > 0, g.canvases);
  check('그리드: 화면 안', inView(await rectOf(page, 'command-list', '.picker')));
  await page.keyboard.type('딸');
  const g2 = await pickerUntil(page, (p) => p.items === 1);
  check('그리드: 검색창에 친 글자로 거름', g2.items === 1, JSON.stringify(g2));
  await page.keyboard.press('Enter');
  const body = await until(async () => ((await fieldText(page, 'body')).includes('딸기') ? fieldText(page, 'body') : null));
  check('그리드: 고르면 본문에', !!body && !body.includes('/tgrid'), body ?? (await fieldText(page, 'body')));
  await escUntilClosed(page);
  await focusField(page, 'body');
  await page.evaluate(() => document.activeElement?.blur());

  // --- 설정 화면: 대화상자·드롭다운·좁은 창
  await page.evaluate(() => window.__ui.openSettings('ui-a'));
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
      // 가로로 넘쳐 잘리는 칸 (스크롤바 없이 넘치는 글자 등)
      return [...(root?.querySelectorAll('.dialog, .detail, .nav') ?? [])].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className);
    });
    check(`설정 화면: ${w}×${h} 창에서도 화면 안·가로로 넘치지 않음`, inView(d) && overflow.length === 0, JSON.stringify({ d, overflow }));
  }
  await page.setViewport({ width: 1280, height: 800 });
  await page.keyboard.press('Escape');
  check('설정 화면: Esc로 닫힘', await until(async () => !(await settingsOpen(page))));

  // --- 키 격리·오류
  const leaked = await leaks(page);
  check('화면 안에서 친 키가 페이지(document capture)에 닿지 않음 (stopKeyLeaks)', leaked.length === 0, JSON.stringify(leaked.slice(0, 5)));
  check('스크립트 오류 없음', errors.length === 0, errors.join(' / '));
  await page.evaluate(() => window.__ui.stop());
}

const started = Date.now();
const port = await freePort();
const server = await createServer({
  configFile: false,
  root: UI_DIR,
  logLevel: 'warn',
  // 다른 서버(사용자·dev:test)의 의존성 캐시와 섞이지 않게
  cacheDir: path.join(REPO, 'node_modules', '.vite-ui-check'),
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, fs: { allow: [REPO] } },
  define: {
    __BUILD_VERSION__: JSON.stringify('0.0.0-ui'),
    __DEBUG_BUILD__: JSON.stringify(true),
    __REPO_URL__: JSON.stringify('https://github.com/ArcaCommand/arca-command-core'),
  },
  resolve: { alias: { $: path.join(UI_DIR, 'gm.js') } },
});
try {
  await server.listen();
  const url = `http://127.0.0.1:${port}/`;
  console.log(`UI 하네스: ${url} (${firefox ? "firefox" : "chrome"})`);
  await withBrowser(async (browser) => {
    const page = await openPage(browser);
    try {
      await run(page, url);
    } finally {
      await page.setViewport(null).catch(() => {});
      await releasePage(browser, page);
    }
  });
} finally {
  await server.close();
}
console.log(`${fails ? `실패 ${fails}` : '모두 통과'} (${Math.round((Date.now() - started) / 1000)}초)`);
process.exitCode = fails ? 1 : 0;
