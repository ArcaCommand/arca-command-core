// 아카라이브 페이지를 열어 스크립트(tools/scripts.mjs)의 콘솔 로그와 페이지 오류를 모은다 (설치·동작 확인)
//   node tools/browser/check-site.mjs [--firefox] [--keep] [--all-errors] [url] [초]
//   url이 없으면 아카라이브 메인 페이지에서 처음 보이는 채널(profiles.mjs의 findTestChannel)을 연다
//   --keep: 끝나도 탭을 닫지 않는다 (눈으로 볼 때)
// 브라우저는 닫지 않는다. 닫을지는 턴이 끝날 때 정한다 (turn-end.mjs, pnpm browser:stop).
// 같은 주소의 탭이 이미 열려 있으면 새 탭을 열지 않고 그 탭을 새로 고쳐 쓴다 (원래 있던 탭이므로 끝나도 닫지 않는다).
//   --all-errors: 사이트 자체의 오류(Cloudflare 등)도 보인다
// 로그는 디버그 빌드(개발 서버 포함)에서만 나온다. 오류(error)는 배포 빌드에서도 나온다.
import { LOG_PREFIXES, scriptLogPrefix, findTestChannel, handleDialogs, ignoreBrokenPipe, openPage, pickBrowser, releasePage } from './profiles.mjs';

ignoreBrokenPipe();
const { mod, flags, rest } = await pickBrowser();
// 숫자만 있는 인수는 기다릴 초, 나머지는 주소로 본다 (순서 상관없이 `check-site.mjs 3`도 된다)
const givenUrl = rest.find((a) => !/^\d+(\.\d+)?$/.test(a));
const secArg = rest.find((a) => /^\d+(\.\d+)?$/.test(a)) ?? '5';
const keep = flags.includes('--keep');
const allErrors = flags.includes('--all-errors');

/** 끝의 / 와 #조각은 무시하고 같은 주소인지 본다 */
const sameUrl = (a, b) => {
  const norm = (u) => {
    try {
      const x = new URL(u);
      x.hash = '';
      return x.href.replace(/\/$/, '');
    } catch {
      return u;
    }
  };
  return norm(a) === norm(b);
};

await mod.withBrowser(async (browser) => {
  // 주소를 주지 않았으면 새 탭에서 테스트할 채널을 찾는다 (그 탭을 그대로 쓴다)
  const finder = givenUrl ? null : await openPage(browser);
  const url = givenUrl ?? (await findTestChannel(/** @type {import('puppeteer-core').Page} */ (finder)));
  const existing = finder ? null : (await browser.pages()).find((p) => sameUrl(p.url(), url));
  const page = finder ?? existing ?? (await openPage(browser)); // 띄울 때 생긴 빈 탭이 있으면 그것을 쓴다
  if (existing) await page.bringToFront().catch(() => {});
  handleDialogs(page); // alert·confirm·prompt에서 멈추지 않게 닫는다 (confirm·prompt는 취소)
  // 나가기 확인(beforeunload) 창은 withBrowser가 모든 탭에서 수락한다 (profiles.mjs의 acceptLeavePrompts)
  /** 접두어마다 로그 수 @type {Record<string, number>} */
  const counts = Object.fromEntries(LOG_PREFIXES.map((p) => [p, 0]));
  page.on('console', async (m) => {
    const t = m.text();
    const prefix = scriptLogPrefix(t);
    if (!prefix) return;
    counts[prefix]++;
    // 객체 인수는 text()에서 [object Object]가 되므로 값을 꺼내 JSON으로 보인다 (못 꺼내면 text 그대로)
    // Error는 JSON으로 {}가 되므로 스택(없으면 이름: 메시지)을 문자열로 꺼낸다
    const parts = await Promise.all(
      m.args().map((a) =>
        a
          .evaluate((v) => (v instanceof Error ? v.stack || `${v.name}: ${v.message}` : null))
          .then((s) => s ?? a.jsonValue())
          .catch(() => undefined),
      ),
    );
    const shown = parts.every((p) => p !== undefined)
      ? parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')
      : t;
    console.log(`[${m.type()}]`, shown.slice(0, 400));
  });
  // 잡히지 않은 오류: 기본은 이 스크립트(개발 서버 127.0.0.1:32xx · 접두어)와 관련된 것만 보인다. --all-errors면 사이트 자체 오류도
  let otherErrors = 0;
  page.on('pageerror', (e) => {
    const s = `${e?.message ?? e}\n${e?.stack ?? ''}`;
    if (allErrors || /127\.0\.0\.1:32\d\d|localhost:32\d\d|ArcaCommand|userscript/i.test(s)) console.log('[pageerror]', s.trim().slice(0, 600));
    else otherErrors++;
  });
  try {
    // 열린 탭은 새로 고쳐야 처음 호출해올 때의 로그부터 받을 수 있다
    if (existing) console.log('열린 탭을 새로 고침');
    const load = existing ? page.reload({ waitUntil: 'domcontentloaded' }) : page.goto(url, { waitUntil: 'domcontentloaded' });
    await load.catch((e) => console.log(existing ? 'reload' : 'goto', e.message));
    await new Promise((r) => setTimeout(r, Number(secArg) * 1000));
    console.log('주소:', page.url(), '| 제목:', await page.title().catch(() => '?'));
    for (const p of LOG_PREFIXES) {
      console.log(counts[p] ? `${p} 로그 ${counts[p]}줄` : `${p} 로그 없음 (스크립트가 설치·활성화돼 있는지, 개발 서버가 켜져 있는지 확인)`);
    }
    if (otherErrors) console.log(`사이트 자체 오류 ${otherErrors}건은 숨김 (--all-errors로 보기)`);
  } finally {
    if (!keep && !existing) await releasePage(browser, page);
  }
});
