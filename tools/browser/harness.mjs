// 브라우저 테스트 하네스 페이지 서버. 아카라이브 대신 로컬 빈 페이지를 띄워, 테스트 브라우저의 Tampermonkey가
// 디버그 빌드 스크립트(아카커맨드·테스트 클라이언트)를 그 페이지에 실제로 주입하게 한다.
// 디버그 빌드 헤더의 @include(`http://127.0.0.1:*/b/aha-harness*`, 아카커맨드 userscript.meta.js의 HARNESS_INCLUDE)가 이 주소를 받는다.
// 주소를 아카라이브 모양(/b/<채널>, /b/<채널>/write)으로 두어 아카커맨드의 페이지 종류 판별(site/page.js)이 그대로 맞는다.
// 사이트에 가지 않으므로 봇 검사·사이트 쓰기 걱정이 없다. 사이트에서만 확인되는 것(에디터·업로드·선택자)은 smoke가 실제 아카라이브에서 본다.
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { USER_PORTS } from '../scripts.mjs';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'harness');
/** 하네스 채널 이름 (헤더의 @include와 같게) */
export const HARNESS_CHANNEL = 'aha-harness';

/** 주소 → 페이지 파일 */
const PAGES = {
  [`/b/${HARNESS_CHANNEL}`]: 'list.html',
  [`/b/${HARNESS_CHANNEL}/write`]: 'write.html',
};

/** 3250부터 빈 포트 (dev:test가 3201부터 쓰므로 떨어뜨려 두고, 사용자 포트는 건너뛴다) */
export async function freePort() {
  const isFree = (port) =>
    new Promise((resolve) => {
      const s = net.createServer();
      s.once('error', () => resolve(false));
      s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
    });
  for (let p = 3250; p <= 3299; p++) if (!USER_PORTS.includes(p) && (await isFree(p))) return p;
  throw new Error('3250~3299에 빈 포트가 없다');
}

/**
 * 하네스 서버를 띄운다. 다 쓰면 close()
 * @returns {Promise<{ list: string, write: string, origin: string, close: () => Promise<void> }>}
 */
export async function startHarness() {
  const port = await freePort();
  const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url ?? '/', 'http://127.0.0.1');
    const file = PAGES[pathname.replace(/\/$/, '')];
    if (!file) {
      res.writeHead(pathname === '/favicon.ico' ? 204 : 404).end();
      return;
    }
    const html = await readFile(path.join(DIR, file));
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(html);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(undefined));
  });
  const origin = `http://127.0.0.1:${port}`;
  return {
    origin,
    list: `${origin}/b/${HARNESS_CHANNEL}`,
    write: `${origin}/b/${HARNESS_CHANNEL}/write`,
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}
