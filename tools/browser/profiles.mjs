// 테스트 브라우저 공용 설정: 전용 프로필 위치와 개발 서버 주소
// 프로필(브라우저 데이터)은 용량이 커서 저장소 밖 사용자 홈 폴더에 둔다. AHA_PROFILES 환경 변수로 바꿀 수 있다.
import os from 'node:os';
import path from 'node:path';
import { readState } from '../dev-test.mjs';
import { knownScripts } from '../scripts.mjs';
import { acquireLock } from './lock.mjs';

export const ROOT = process.env.AHA_PROFILES ?? path.join(os.homedir(), '.browser-test-profiles', 'arcaholoassistant');
export const DOWNLOADS = path.join(ROOT, 'downloads');

/**
 * 테스트에 쓰는 개발 서버 포트 (스크립트 id → 포트). 사용자가 직접 띄우는 `pnpm dev`의 포트(3200·3210·3220)는 쓰지 않고,
 * `pnpm dev:test`(tools/dev-test.mjs)가 3201부터 골라 띄운 포트를 읽는다.
 * 테스트용 서버가 없으면 오류를 낸다 (사용자 서버에 잘못 붙지 않게)
 * @returns {Record<string, number>}
 */
export function devPorts() {
  const s = readState();
  if (s) return s.ports;
  throw new Error('테스트용 개발 서버가 꺼져 있다. 먼저 `pnpm dev:test`를 띄운다 (3201번부터)');
}

/**
 * 테스트용 개발 서버가 내주는 설치용 유저스크립트 (vite-plugin-monkey 개발 모드). 띄운 순서(아카커맨드 먼저)대로.
 * 테스트 서버가 띄운 스크립트만 (tools/scripts.mjs)
 */
export const devInstallUrls = () => {
  const ports = devPorts();
  return Object.entries(ports).map(([id, port]) => ({
    ...(knownScripts().find((s) => s.id === id) ?? { id, name: id }),
    url: `http://localhost:${port}/__vite-plugin-monkey.install.user.js`,
  }));
};

/** 콘솔 로그 접두어 (각 스크립트의 src/platform/log.js) */
export const LOG_PREFIXES = knownScripts().map((s) => s.log);

/** 스크립트의 로그인지. 맞으면 그 접두어 @param {string} text */
export const scriptLogPrefix = (text) => LOG_PREFIXES.find((p) => text.includes(p)) ?? null;

/**
 * 테스트할 채널의 글 목록 주소. 채널을 도구에 고정하지 않고, 아카라이브 메인 페이지에서 가장 처음 보이는 채널 링크를 쓴다
 * (로그인했으면 구독 채널, 아니면 메인 페이지의 채널 목록). 탭이 메인 페이지로 이동한다.
 * @param {import('puppeteer-core').Page} page
 * @returns {Promise<string>} 예: https://arca.live/b/<채널>
 */
export async function findTestChannel(page) {
  await page.goto('https://arca.live/', { waitUntil: 'domcontentloaded' });
  const handle = await page.waitForFunction(
    () => {
      const a = [...document.querySelectorAll('a[href]')].find((x) => /^\/b\/[^/?#]+\/?$/.test(x.getAttribute('href') ?? '') && x.offsetParent);
      return a ? a.href.replace(/\/$/, '') : null;
    },
    { timeout: 20000 },
  );
  return /** @type {string} */ (await handle.jsonValue());
}

/**
 * 글 목록에서 테스트할 글보기 링크. 공지(`a.vrow.notice`: 채널 공지·사이트 공지·광고)는 댓글 권한이 없어
 * 댓글창이 없으므로 뺀다. 예: `page.$eval(articleLinkSelector(channel), (a) => a.href)`
 * @param {string} channel 채널 글 목록 주소 (findTestChannel)
 */
export const articleLinkSelector = (channel) => `a.vrow.column:not(.notice)[href*="${new URL(channel).pathname}/"]`;

/** 출력을 받는 쪽이 먼저 닫혀도(| head 등) 죽지 않게 한다: 죽으면 끊지 못해 Firefox 세션이 남는다 */
export function ignoreBrokenPipe() {
  process.stdout.on('error', () => {});
}

/**
 * alert·confirm·prompt 창을 바로 닫고 무슨 창이었는지 출력한다.
 * 창을 아무도 닫지 않으면 페이지가 그 자리에서 멈추고 이후 evaluate 등도 응답하지 않는다.
 * confirm·prompt는 **취소**한다: 삭제·이동 확인 같은 사이트에 남는 동작을 테스트 브라우저가 실행하지 않게 하기 위해서다.
 * beforeunload(나가기 확인)는 여기서 다루지 않는다. withBrowser가 모든 탭에서 수락한다(acceptLeavePrompts).
 * @param {import('puppeteer-core').Page} page
 */
export function handleDialogs(page) {
  page.on('dialog', (d) => {
    const type = d.type();
    if (type === 'beforeunload') return;
    console.log(`[dialog:${type}]`, d.message().slice(0, 300), type === 'alert' ? '→ 확인' : '→ 취소');
    (type === 'alert' ? d.accept() : d.dismiss()).catch(() => {});
  });
}

const BLANK_URLS = new Set(['about:blank', 'about:newtab', 'about:home', 'chrome://newtab/', 'chrome://new-tab-page/']);

/**
 * 빈 탭인지. Firefox BiDi는 확장 페이지 주소도 about:blank로 알려 줄 때가 있어 탭 안에서 다시 본다
 * (못 보면 빈 탭이 아닌 것으로 친다: 모르는 탭이 있으면 브라우저를 닫지 않게)
 * @param {import('puppeteer-core').Page} page
 */
export async function isBlankPage(page) {
  if (!BLANK_URLS.has(page.url())) return false;
  const href = await page.evaluate(() => location.href).catch(() => null);
  return href !== null && BLANK_URLS.has(href);
}

/**
 * 테스트할 탭을 하나 얻는다. 브라우저를 띄울 때 생긴 빈 탭이 있으면 그것을 쓰고, 없으면 새 탭을 연다
 * (빈 탭을 남겨 둔 채 옆에 새 탭을 열지 않게)
 * @param {import('puppeteer-core').Browser} browser
 */
export async function openPage(browser) {
  for (const p of await browser.pages()) {
    if (await isBlankPage(p)) return p;
  }
  return browser.newPage();
}

/**
 * 다 쓴 탭을 치운다. 마지막 탭이면 닫지 않고 빈 탭으로 되돌린다
 * (마지막 탭을 닫으면 창이 닫히며 연결이 끊기므로. 브라우저 닫기는 턴이 끝날 때 따로 정한다)
 * @param {import('puppeteer-core').Browser} browser
 * @param {import('puppeteer-core').Page} page
 */
export async function releasePage(browser, page) {
  if (page.isClosed()) return;
  const others = (await browser.pages().catch(() => [])).filter((p) => p !== page);
  if (others.length) await page.close().catch(() => {});
  else await page.goto('about:blank').catch(() => {});
}

/** 아카라이브 주소인지 (arca.live와 그 하위 도메인) @param {string} url */
function isArcaUrl(url) {
  try {
    const { hostname } = new URL(url);
    return hostname === 'arca.live' || hostname.endsWith('.arca.live');
  } catch {
    return false;
  }
}

/** 사이트에 아무것도 남기지 않는 요청 방식 */
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** 이미 막는 장치를 건 탭 @type {WeakSet<import('puppeteer-core').Page>} */
const guardedPages = new WeakSet();

/**
 * 탭 하나에서 아카라이브로 가는 쓰기 요청(GET·HEAD·OPTIONS가 아닌 것: 댓글·글 작성, 추천, 삭제 등)을 막는다.
 * 막은 요청은 `[blocked:<방식>] <주소>`로 출력한다. 다른 사이트(Tampermonkey·개발 서버·구글 등)의 요청은 그대로 둔다.
 * 다른 핸들러와 함께 쓸 수 있게 협조 모드(우선순위)로 처리한다.
 * @param {import('puppeteer-core').Page} page
 */
export async function guardPage(page) {
  if (guardedPages.has(page) || page.isClosed()) return;
  guardedPages.add(page);
  // Firefox는 about: 페이지(막 띄운 창의 about:home 등)에서 건 가로채기가 웹 페이지로 이동한 뒤에는 듣지 않는다.
  // 그래서 웹 페이지가 아닌 탭은 처음 웹 페이지로 이동했을 때 건다 (이동 직후의 읽기 요청 몇 개만 지나간다)
  if (!/^https?:/.test(page.url())) {
    const onNav = (frame) => {
      if (frame !== page.mainFrame() || !/^https?:/.test(frame.url())) return;
      page.off('framenavigated', onNav);
      enableGuard(page);
    };
    page.on('framenavigated', onNav);
    return;
  }
  await enableGuard(page);
}

/** @param {import('puppeteer-core').Page} page */
async function enableGuard(page) {
  try {
    await page.setRequestInterception(true);
  } catch (e) {
    guardedPages.delete(page);
    // 막지 못하는 탭(확장 내부 페이지 등)은 건너뛴다. 아카라이브 탭이면 알린다
    if (isArcaUrl(page.url())) console.log(`[guard] 쓰기 요청 막기를 걸지 못함: ${page.url()} (${e.message})`);
    return;
  }
  page.on('request', (req) => {
    if (req.isInterceptResolutionHandled()) return;
    if (!READ_METHODS.has(req.method()) && isArcaUrl(req.url())) {
      console.log(`[blocked:${req.method()}] ${req.url().slice(0, 200)}`);
      req.abort('blockedbyclient', 1).catch(() => {});
    } else {
      req.continue(req.continueRequestOverrides(), 0).catch(() => {});
    }
  });
}

/** 이미 나가기 확인 핸들러를 건 탭 @type {WeakSet<import('puppeteer-core').Page>} */
const leavePromptPages = new WeakSet();

/**
 * 나가기 확인(beforeunload: "사이트에서 나가시겠습니까?") 창을 바로 수락한다.
 * 글쓰기 화면은 본문이 있으면 새로 고침·이동 때마다 이 창을 띄우고, 아무도 닫지 않으면 reload·goto가 멈춘다.
 * 테스트 브라우저에서 쓰던 글은 버려도 되므로 수락한다 (글이 사이트에 저장되는 것이 아니라 화면에서 버려질 뿐이다).
 * @param {import('puppeteer-core').Page} page
 */
export function acceptLeavePrompts(page) {
  if (leavePromptPages.has(page) || page.isClosed()) return;
  leavePromptPages.add(page);
  page.on('dialog', (d) => {
    if (d.type() === 'beforeunload') d.accept().catch(() => {});
  });
}

/**
 * 테스트 브라우저에서 아카라이브에 글·댓글을 쓰거나 추천하는 등 사이트에 남는 동작이 실수로라도 일어나지 않게,
 * 연결한 동안 모든 탭(지금 있는 탭·새로 열리는 탭)에 guardPage를 건다.
 * 새로 고침이 나가기 확인 창에 막히지 않게 acceptLeavePrompts도 함께 건다.
 * 연결을 끊으면 막기도 풀린다: 사용자가 그 창에서 직접 로그인·조작하는 데는 영향이 없다.
 * @param {import('puppeteer-core').Browser} browser
 */
export async function guardSiteWrites(browser) {
  browser.on('targetcreated', async (target) => {
    if (target.type() !== 'page') return;
    const page = await target.page().catch(() => null);
    if (!page) return;
    acceptLeavePrompts(page);
    await guardPage(page);
  });
  for (const page of await browser.pages()) {
    acceptLeavePrompts(page);
    await guardPage(page);
  }
}

/**
 * 브라우저 모듈(chrome.mjs·firefox.mjs)의 withBrowser를 만든다.
 * 붙기 전에 테스트 브라우저 락(lock.mjs)을 잡는다: 다른 작업 폴더(세션)가 쓰는 중이면 붙지 않고 오류를 낸다.
 * 연결하면 guardSiteWrites로 아카라이브 쓰기 요청을 막는다.
 * fn(browser)를 호출한 뒤, 오류가 나도 반드시 끊는다. **브라우저는 닫지 않는다**:
 * 사용자가 로그인·화면 확인 등으로 작업을 거들어야 할 수 있어서, 닫을지는 에이전트가 턴이 끝날 때 정한다
 * (turn-end.mjs가 Stop 훅에서 떠 있는 브라우저를 알려 주고, 닫을 때는 `pnpm browser:stop`).
 * @param {{ name: import('./lock.mjs').BrowserName, connect: () => Promise<import('puppeteer-core').Browser> }} mod
 */
export function makeWithBrowser({ name, connect }) {
  return async function withBrowser(fn) {
    acquireLock(name);
    const browser = await connect();
    try {
      await guardSiteWrites(browser);
      return await fn(browser);
    } finally {
      await browser.disconnect().catch(() => {});
    }
  };
}

/** 명령줄 인수: `--firefox`면 Firefox, 아니면 Chrome. 나머지는 위치 인수 */
export async function pickBrowser(argv = process.argv.slice(2)) {
  const firefox = argv.includes('--firefox');
  const mod = await import(firefox ? './firefox.mjs' : './chrome.mjs');
  return { firefox, mod, flags: argv.filter((a) => a.startsWith('--')), rest: argv.filter((a) => !a.startsWith('--')) };
}
