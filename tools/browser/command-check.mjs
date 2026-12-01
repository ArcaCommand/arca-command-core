// 아카커맨드의 기능을 실제 페이지에서 모두 시험한다. 다른 저장소 없이 이 저장소의 시험 클라이언트(packages/test-client)로 한다.
//   node tools/browser/command-check.mjs [--firefox] [basic|scenarios|all]
//   basic: 명령어 입력창(/thost·/tlist·/tb·/tpanel)·설정 탭과 동작 버튼, 글쓰기 본문의 후보 목록·옵션·사유·격자·후보 그림·두 번째 단계·
//          늦은 데이터(refresh)·결과 값(write·remove·open·Promise)·입력 칸 직접 다루기·Ctrl+Enter·그림 올리기, 댓글창
//   scenarios: 아카커맨드 없음(안내 띠·닫기·다시 보지 않기)·늦게 뜸, 클라이언트가 늦게 뜸·하나뿐, 규약 버전이 다른 스크립트·아카커맨드
// 시험용 개발 서버(`pnpm dev:test`)의 스크립트를 설치(`browser:install`)해 두고 쓴다. 시험 채널은 아카라이브 메인 페이지에서 처음 보이는 채널이다.
// scenarios는 디버그 빌드의 시작 지연 장치(platform/debug-gate.js, localStorage `arca-command:debug-start:<id>`)로 뜨는 순서를 바꾼다.
// 사이트에 남는 동작은 하지 않는다 (글·댓글 등록 없음, 쓴 본문·댓글은 비운다. withBrowser가 쓰기 요청도 막는다: /tupload는 "올리지 못함"이 맞다).
// 브라우저는 닫지 않는다. 닫을지는 턴이 끝날 때 정한다.
import { articleLinkSelector, devPorts, findTestChannel, handleDialogs, ignoreBrokenPipe, openPage, pickBrowser, releasePage, scriptLogPrefix } from './profiles.mjs';

ignoreBrokenPipe();
const { mod, rest } = await pickBrowser();
const { withBrowser } = mod;
const what = rest[0] ?? 'all';

/** 시험 클라이언트 두 판 (packages/test-client/src/variant.js) */
const A = { id: 'arca-command-test', name: '아카커맨드 시험' };
const B = { id: 'arca-command-test-b', name: '아카커맨드 시험 B' };
const IDS = ['arca-command', A.id, B.id];

const served = Object.keys(devPorts());
const lacking = IDS.filter((id) => !served.includes(id));
if (lacking.length) throw new Error(`시험 서버에 ${lacking.join(', ')}이(가) 없다. \`pnpm dev:test\`를 다시 띄운 뒤 \`pnpm browser:install\``);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'OK ' : 'FAIL'} ${name}${extra ? ` — ${String(extra).slice(0, 300)}` : ''}`);
  if (!ok) fails++;
};
/** 시험할 채널의 글 목록 주소 (withBrowser 안에서 정한다) */
let LIST = '';

/** 화면 호스트의 shadow 글자 */
const hostText = (page, name) =>
  page.evaluate((n) => {
    const h = [...document.querySelectorAll(`[data-arca-command="${n}"]`)].find((x) => x.shadowRoot);
    if (!h?.shadowRoot) return null;
    // <style>의 글자는 빼고 읽는다
    return [...h.shadowRoot.childNodes].filter((c) => c.nodeName !== 'STYLE').map((c) => c.textContent).join(' ').replace(/\s+/g, ' ').trim();
  }, name);
/** 화면 호스트의 보이는 목록 항목 */
const options = (page, name) =>
  page.evaluate((n) => {
    const h = [...document.querySelectorAll(`[data-arca-command="${n}"]`)].find((x) => x.shadowRoot);
    if (!h) return null;
    const panel = h.shadowRoot.querySelector('[role="dialog"], .palette, .picker');
    if (panel && panel.hidden) return [];
    return [...h.shadowRoot.querySelectorAll('[role="option"]')].map((o) => o.textContent.replace(/\s+/g, ' ').trim());
  }, name);
/** 입력 칸 피커(command-list)의 모양: 열렸는지·목록/격자·항목·그림(canvas) 수·글자 */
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

/** 명령어 입력창을 열어 명령어 이름 목록 */
async function paletteNames(page) {
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('/');
  await sleep(700);
  const names = (await options(page, 'command-palette')) ?? [];
  await page.keyboard.press('Escape');
  await sleep(300);
  return names.map((n) => (n.match(/^\/[a-z]+/) ?? [n])[0]);
}

/** 명령어 입력창에 글자를 치고 Enter (입력창은 실행 뒤 닫힌다) */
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
      tabs: [...root.querySelectorAll('[data-script]')].map((t) => t.textContent.replace(/\s+/g, ' ').trim().replace(/v[\d.]+$/, '') + (t.getAttribute('aria-selected') === 'true' ? '*' : '')),
      items: [...root.querySelectorAll('[data-id]')].map((t) => t.dataset.id),
    };
  });

/** 스크립트 로그를 모은다 (클라이언트의 console.error는 `[<이름>]`으로 시작한다) */
function collectLogs(page) {
  const logs = [];
  page.on('console', (m) => {
    const t = m.text();
    if (scriptLogPrefix(t) || /\[아카커맨드 시험( B)?\]/.test(t)) logs.push(t);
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
    // --- 글 목록: 명령어 입력창·설정 화면
    await page.goto(LIST, { waitUntil: 'domcontentloaded' });
    await setGates(page, {});
    // 세 스크립트가 모두 이어질 때까지 (개발 서버라 처음에는 늦을 수 있다)
    await sleep(6000);
    const names = await paletteNames(page);
    check('명령어 입력창: 두 스크립트의 명령어와 /settings', ['/settings', '/tlist', '/thost', '/tpanel', '/tb'].every((n) => names.includes(n)), names.join(' '));
    check('명령어 입력창: 입력창에서 못 쓰는 명령어는 없음', !names.includes('/tgrid') && !names.includes('/ttarget'), names.join(' '));

    const s = await settingsTabs(page, A.id);
    check('설정 탭은 이름순, 시험으로 열면 그 탭', s?.tabs.join(',') === `${A.name}*,${B.name}`, JSON.stringify(s?.tabs));
    check('설정 탭의 기능과 의존 모듈', !!s && ['list-command', 'grid-command', 'host-command', 'test-module'].every((id) => s.items.includes(id)), s?.items.join(','));

    // 설정 화면의 동작 버튼 (의존 모듈): 누르면 스크립트의 runAction이 돌고 돌려준 글자가 안내에 보인다
    await page.evaluate((sid) => window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'openSettings', id: sid, c: 'test#1' }) })), A.id);
    await sleep(700);
    await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('[data-id="test-module"]'))?.click());
    await sleep(400);
    await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('button.action[data-action="ping"]'))?.click());
    await sleep(1800);
    const note = await page.evaluate(() => document.querySelector('[data-arca-command="settings-panel"]')?.shadowRoot?.querySelector('.note')?.textContent ?? '');
    check('설정 화면 동작 버튼 → 스크립트가 돌려준 안내', note.includes('응답했습니다'), note);
    await page.keyboard.press('Escape');
    await sleep(300);

    await paletteRun(page, 'thost 알림');
    check('입력창 /thost 알림 → 알림(toast)', (await hostText(page, 'toast'))?.includes('thost: 알림'), await hostText(page, 'toast'));
    await paletteRun(page, 'thost 상태');
    const st = await hostText(page, 'toast');
    check('입력창 /thost 상태 → 연결·페이지·호스트 기능', !!st && st.includes('ready · list') && st.includes('upload'), st);
    await paletteRun(page, 'tlist 바나');
    check('입력창 /tlist 바나 → 고른 후보로 run', (await hostText(page, 'toast'))?.includes('tlist: 바나나'), await hostText(page, 'toast'));
    await paletteRun(page, '시험목록 키');
    check('별명 /시험목록', (await hostText(page, 'toast'))?.includes('tlist: 키위'), await hostText(page, 'toast'));
    await paletteRun(page, 'tb');
    check('입력창 /tb (두 번째 스크립트)', (await hostText(page, 'toast'))?.includes('tb: 실행'), await hostText(page, 'toast'));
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
    check('입력창 /tpanel → 기능의 화면 (사이트 테마·호스트 속성)', !!panel && panel.theme === (panel.dark ? 'dark' : 'light') && panel.text.includes('ready'), JSON.stringify(panel));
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

      // 잘못 쓴 값 → 후보 대신 사유
      await page.keyboard.type(' /tlist -n x 사');
      await sleep(1000);
      const p3 = await picker(page);
      check('/tlist -n x 사 → 후보 대신 사유(hint)', p3.text.includes('-n에는'), p3.text);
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

      // 격자: 묶음·그림·검색·두 번째 단계
      await page.keyboard.type('/tgrid');
      await sleep(800);
      await page.keyboard.press('Enter');
      await sleep(1500);
      const g1 = await picker(page);
      check('/tgrid Enter → 격자와 묶음', g1.layout === 'grid' && g1.items.length === 8 && ['빨강', '노랑'].every((x) => g1.text.includes(x)), `${g1.layout} ${g1.items.length}`);
      check('후보 그림(picture) → canvas', g1.canvases > 0, g1.canvases);
      await page.keyboard.type('사과');
      await sleep(800);
      await page.keyboard.press('Enter');
      await sleep(700);
      const g2 = await picker(page);
      check('두 번째 단계(options) → 품종 목록', g2.layout === 'list' && g2.items.some((o) => o.includes('풋사과')), g2.items.join(' | '));
      await page.keyboard.press('Enter');
      await sleep(600);
      check('두 번째 단계에서 고른 것이 들어감', (await bodyHtml(page)).includes('사과 풋사과'), (await bodyHtml(page)).slice(0, 200));

      // 늦은 데이터: 사유 → refresh() → 목록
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
      await page.keyboard.type(' /tresult 격자');
      await sleep(900);
      await page.keyboard.press('Enter');
      await sleep(700);
      check('open: grid → 격자로', (await picker(page)).layout === 'grid');
      await page.keyboard.press('Escape');
      await sleep(300);
      await clearBody(page);

      // 입력 칸 직접 다루기·두 번째 스크립트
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

      // 그림 올리기 (시험 브라우저는 아카라이브 쓰기 요청을 막으므로 "올리지 못함"까지 온다)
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
    // /tupload의 "올리지 못함"은 시험 브라우저가 막아서 생기는 기대한 결과다
    const errs = logs.filter((l) => /오류|error/i.test(l) && !l.includes('tupload: 올리지 못함'));
    check('스크립트 오류 로그 없음', errs.length === 0, errs.join(' / '));
  } finally {
    await releasePage(browser, page);
  }
}

/** 아카커맨드가 없을 때의 안내 띠 (command-client/src/notice.js): 띠 개수·글자·설치하기 버튼 */
const notice = (page) =>
  page.evaluate(() => {
    const hosts = document.querySelectorAll('[data-arca-command-notice]');
    const root = hosts[0]?.shadowRoot;
    return { count: hosts.length, text: root?.querySelector('.lines')?.textContent ?? '', install: !!root?.querySelector('.install') };
  });
/** 안내 띠의 버튼을 누른다 @param {'close' | 'never'} which */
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
    check('아카커맨드가 없으면 / 입력창이 뜨지 않음', p1.length === 0, p1.join(' '));
    check('클라이언트는 기능을 실행하지 않음', !logs.some((l) => l.includes('기능 실행')), logs.join(' / '));
    const n1 = await notice(page);
    check('안내 띠 하나에 두 스크립트가 한 줄로', n1.count === 1 && new RegExp(`${names}: 아카커맨드`).test(n1.text), JSON.stringify(n1));
    check('안내 띠에 설치하기 버튼', n1.install);
    await clickNotice(page, 'close');
    await sleep(300);
    check('닫기 → 띠가 사라짐', (await notice(page)).count === 0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(3500);
    check('닫기는 그 페이지만: 새로 고치면 다시 뜸', (await notice(page)).count === 1);
    await clickNotice(page, 'never');
    await sleep(300);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(3500);
    check('다시 보지 않기 → 새로 고쳐도 뜨지 않음', (await notice(page)).count === 0);

    // 2. 아카커맨드가 늦게 뜸 (클라이언트 먼저)
    await run('아카커맨드 3초 늦게', { 'arca-command': 3000 }, 1500);
    check('아카커맨드가 뜨기 전에는 기능 없음', !logs.some((l) => l.includes('기능 실행')));
    await sleep(3500);
    check('이어진 뒤 안내 띠 없음', (await notice(page)).count === 0);
    const p2 = await paletteNames(page);
    check('늦게 뜬 아카커맨드에 두 스크립트가 이어짐', ['/tlist', '/tb', '/settings'].every((n) => p2.includes(n)), p2.join(' '));
    const s2 = await settingsTabs(page);
    check('설정 탭 둘', s2?.tabs.length === 2, JSON.stringify(s2?.tabs));

    // 3. 클라이언트가 늦게 뜸 (아카커맨드 먼저)
    await run('두 클라이언트 3초 늦게', { [A.id]: 3000, [B.id]: 2000 }, 1000);
    const p3a = await paletteNames(page);
    check('클라이언트가 뜨기 전 입력창에는 /settings만', p3a.join(' ') === '/settings', p3a.join(' '));
    await sleep(3500);
    const p3 = await paletteNames(page);
    check('늦게 뜬 클라이언트의 명령어가 보임', ['/tlist', '/tb'].every((n) => p3.includes(n)), p3.join(' '));
    const s3 = await settingsTabs(page, B.id);
    check('늦게 떠도 탭은 이름순·고른 탭', s3?.tabs.join(',') === `${A.name},${B.name}*`, JSON.stringify(s3?.tabs));

    // 4. 클라이언트가 하나뿐
    await run('시험 B만', { [A.id]: 'off' }, 3500);
    const p4 = await paletteNames(page);
    check('시험 A의 명령어 없음', !p4.includes('/tlist') && p4.includes('/tb') && p4.includes('/settings'), p4.join(' '));
    const s4 = await settingsTabs(page);
    check('설정 탭은 시험 B 하나', s4?.tabs.join(',') === `${B.name}*`, JSON.stringify(s4?.tabs));

    // 5. 시험 A만
    await run('시험 A만', { [B.id]: 'off' }, 3500);
    const s5 = await settingsTabs(page);
    check('설정 탭은 시험 A 하나', s5?.tabs.join(',') === `${A.name}*`, JSON.stringify(s5?.tabs));

    // 6. 규약 버전이 다른 스크립트가 아카커맨드에 hello (페이지에서 흉내)
    await run('규약 버전이 다른 클라이언트', {}, 3500);
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent('arca-command:host', { detail: JSON.stringify({ t: 'hello', c: 'old#1', p: 99, info: { id: 'old', name: '옛스크립트', version: '9.9' } }) })),
    );
    await sleep(800);
    const toast6 = await hostText(page, 'toast');
    check('아카커맨드가 알림으로 안내', !!toast6 && toast6.includes('옛스크립트') && toast6.includes('아카커맨드를 업데이트'), toast6);
    const s6 = await settingsTabs(page);
    check('버전이 다른 스크립트는 탭에 없음', s6?.tabs.length === 2, JSON.stringify(s6?.tabs));
    check('모두 이어지면 안내 띠 없음', (await notice(page)).count === 0);

    // 6-1. 이어졌다가 다시 아카커맨드가 없음: 다시 보지 않기가 풀려 다시 뜬다
    await run('아카커맨드 다시 없음', { 'arca-command': 'off' }, 3500);
    check('한 번 이어지면 다시 보지 않기가 풀림', (await notice(page)).count === 1);

    // 6-2. 아카커맨드가 늦게 뜨면 띠가 사라짐
    await run('아카커맨드 4초 늦게', { 'arca-command': 4000 }, 2800);
    check('늦게 뜨는 동안은 안내 띠', (await notice(page)).count === 1);
    await sleep(2500);
    check('아카커맨드가 뜨면 띠가 사라짐', (await notice(page)).count === 0);

    // 7. 규약 버전이 다른 아카커맨드 (아카커맨드를 끄고 페이지에서 ready를 흉내)
    await run('규약 버전이 다른 아카커맨드', { 'arca-command': 'off' }, 2500);
    const sent = [];
    await page.exposeFunction('__sawHello', (d) => sent.push(d)).catch(() => {});
    await page.evaluate(() => {
      window.addEventListener('arca-command:host', (e) => /** @type {any} */ (window).__sawHello(/** @type {CustomEvent} */ (e).detail));
      window.dispatchEvent(new CustomEvent('arca-command:client', { detail: JSON.stringify({ t: 'ready', h: 'fake', p: 99, info: {} }) }));
    });
    await sleep(800);
    check('클라이언트가 버전 불일치를 알림 (콘솔)', logs.filter((l) => l.includes('규약 버전이 맞지 않습니다')).length === 2, logs.join(' / '));
    check('클라이언트가 hello로 자기 버전을 알림', sent.filter((d) => JSON.parse(d).t === 'hello').length === 2, sent.length);
    check('클라이언트는 기능을 실행하지 않음', !logs.some((l) => l.includes('기능 실행')));
    const n7 = await notice(page);
    check('안내 띠가 버전 불일치로 바뀜 (어느 쪽을 업데이트할지)', n7.count === 1 && n7.text.includes('버전이 맞지 않아') && n7.text.includes('을(를) 업데이트'), n7.text);
  } finally {
    await setGates(page, {}).catch(() => {});
    await releasePage(browser, page);
  }
}

await withBrowser(async (browser) => {
  const finder = await openPage(browser);
  LIST = await findTestChannel(finder);
  console.log(`시험 채널: ${LIST}`);
  await releasePage(browser, finder);
  if (what === 'basic' || what === 'all') await basic(browser);
  if (what === 'scenarios' || what === 'all') await scenarios(browser);
});
console.log(fails ? `실패 ${fails}` : '모두 통과');
process.exitCode = fails ? 1 : 0;
