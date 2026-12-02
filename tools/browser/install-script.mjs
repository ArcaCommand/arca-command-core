// 유저스크립트를 전용 프로필의 Tampermonkey에 설치·업데이트한다 (설치 페이지의 버튼을 대신 누름)
//   node tools/browser/install-script.mjs [--firefox] [--only=<id>[,<id>]] [url]
// url이 없으면 테스트용 개발 서버(`pnpm dev:test`)가 띄운 스크립트(아카커맨드 먼저)를 차례로 설치한다.
// 사용자가 띄운 `pnpm dev` 서버(3200·3210·3220)는 쓰지 않는다. --only로 일부만 설치한다 (예: --only=arca-command).
// 개발 서버 방식은 한 번 설치하면
// 코드를 고칠 때마다 다시 설치할 필요가 없다 (페이지를 새로 고치면 새 코드를 받는다).
// 브라우저는 닫지 않는다. 닫을지는 턴이 끝날 때 정한다 (turn-end.mjs, pnpm browser:stop).
// 붙을 때 테스트 브라우저 락을 잡는다(withBrowser). 다른 작업 폴더가 쓰는 중이면 설치하지 않는다:
// 설치하면 그 세션의 스크립트를 덮어쓰기 때문이다. 설치에 성공하면 스크립트마다 누구 것인지 적어 둔다(lock.mjs의 recordInstall).
import { devInstallUrls, devPorts, ignoreBrokenPipe, openPage, pickBrowser, releasePage } from './profiles.mjs';
import { recordInstall } from './lock.mjs';

ignoreBrokenPipe();
const { firefox, mod, rest, flags } = await pickBrowser();
const only = flags.find((f) => f.startsWith('--only='))?.slice('--only='.length).split(',').filter(Boolean);
if (only && !rest[0]) {
  const ids = Object.keys(devPorts());
  const unknown = only.filter((id) => !ids.includes(id));
  if (unknown.length) throw new Error(`테스트 서버에 없는 스크립트: ${unknown.join(', ')} (${ids.join(' | ')})`);
}
/** 설치할 것 @type {{ name: string, url: string }[]} */
const targets = rest[0] ? [{ name: rest[0], url: rest[0] }] : devInstallUrls().filter((s) => !only || only.includes(s.id));

const ASK_RE = /^(chrome|moz)-extension:\/\/[^/]+\/ask\.html/;
// 탭의 실제 주소. Firefox BiDi는 확장 페이지 주소를 about:blank로 알려 줄 때가 있어 탭 안에서 본다
const realUrl = async (p) => (ASK_RE.test(p.url()) ? p.url() : await p.evaluate(() => location.href).catch(() => p.url()));

// 설치 탭이면 버튼을 누르고 이름을 돌려준다 (설치 / 업데이트 / 재설치 … 와 취소. 취소가 아닌 첫 버튼).
// 설치 탭이 아니면 null, 버튼이 아직 없으면 ''
const clickInstall = () => {
  if (!/^(chrome|moz)-extension:\/\/[^/]+\/ask\.html/.test(location.href)) return null;
  const btn = [...document.querySelectorAll('input.button.install')].find((b) => b.value !== '취소' && b.value !== 'Cancel');
  if (!btn) return '';
  btn.click();
  return btn.value;
};

/**
 * 한 스크립트를 설치한다 @param {import('puppeteer-core').Browser} browser @param {string} url
 * @returns {Promise<string>} 누른 버튼 이름
 */
async function installOne(browser, url) {
  let opener = null;
  try {
    // 앞서 남은 설치 탭과, 가로채이지 않아 스크립트 글자가 그대로 보이는 탭은 닫는다
    for (const p of await browser.pages()) {
      const u = await realUrl(p);
      if (ASK_RE.test(u) || u === url) await releasePage(browser, p);
    }

    // 설치 탭을 찾아 버튼을 누른다. 모든 탭에서 다시 시도한다:
    // - 설치 탭은 열리는 동안 문맥이 바뀌어("no such frame") 한 번 잡은 탭 객체가 쓸모없어질 수 있다
    // - Chrome Tampermonkey(MV3)는 서비스 워커가 잠들어 있으면 첫 탐색을 가로채지 못할 때가 있다 → 다시 연다 (최대 3번)
    const findAndClick = async () => {
      for (const p of await browser.pages()) {
        if (p === opener) continue;
        const r = await p.evaluate(clickInstall).catch(() => null);
        if (r !== null) sawAsk = true;
        if (r) return r;
      }
      return null;
    };
    let label = null;
    let sawAsk = false;
    for (let attempt = 1; attempt <= 3 && !label; attempt++) {
      // 띄울 때 생긴 빈 탭을 쓰고, 다시 열 때는 같은 탭에서 다시 연다
      if (!opener || opener.isClosed()) opener = await openPage(browser);
      await opener.goto(url).catch(() => {}); // Tampermonkey가 가로채면 탐색이 중단된다
      for (let i = 0; i < 20 && !label; i++) {
        label = await findAndClick();
        if (!label) await new Promise((r) => setTimeout(r, 200));
      }
      // 설치 탭은 떴는데 버튼이 늦게 생기는 경우에는 다시 열지 않고 더 기다린다
      for (let i = 0; i < 50 && !label && sawAsk; i++) {
        label = await findAndClick();
        if (!label) await new Promise((r) => setTimeout(r, 200));
      }
      if (sawAsk) break;
      if (!label && attempt < 3) console.log(`설치 탭이 열리지 않음 → 다시 엶 (${attempt + 1}번째)`);
    }
    if (!label) {
      console.log('열린 탭:', await Promise.all((await browser.pages()).map(realUrl)));
      throw new Error(sawAsk ? '설치 페이지에서 설치 버튼을 찾지 못함' : 'Tampermonkey 설치 페이지가 열리지 않음 (개발 서버가 켜져 있는지 확인)');
    }
    await new Promise((r) => setTimeout(r, 1500));
    return label;
  } finally {
    if (opener) await releasePage(browser, opener);
  }
}

await mod.withBrowser(async (browser) => {
  for (const t of targets) {
    const label = await installOne(browser, t.url);
    console.log(`${t.name}: 누름 ${label}`, firefox ? '(Firefox)' : '(Chrome)');
  }
  // 테스트 서버에서 설치한 스크립트만 적는다 (주소를 따로 준 설치는 누구 것인지 알 수 없다)
  if (!rest[0]) {
    const ports = devPorts();
    recordInstall(firefox ? 'firefox' : 'chrome', Object.fromEntries(targets.map((t) => [t.id, ports[t.id]])));
  }
});
