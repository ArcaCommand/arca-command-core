import { defineConfig } from 'vite';
import monkey from 'vite-plugin-monkey';
import pkg from './package.json' with { type: 'json' };
import userscriptMeta, { REPO } from './userscript.meta.js';

// 버전은 package.json 버전을 그대로 쓴다. Tampermonkey가 업데이트로 인식하게 하려면 package.json 버전을 올린다
const BUILD_VERSION = pkg.version;

/**
 * 개발 서버: `$`(GM API) 모듈을 브라우저가 오래 캐시하지 않게 한다.
 * 이 모듈에는 GM API를 넘겨받을 창 키(머리글 해시)가 박혀 있는데, Vite는 의존성 모듈을 `?v=` + immutable로 내보내므로
 * 머리글이 바뀌어 키가 바뀌어도 브라우저가 옛 키의 모듈을 계속 써서 GM_* 가 undefined가 된다.
 * no-cache로 바꾸면 매번 ETag로 확인해 내용이 바뀌었을 때만 새로 받는다.
 * @returns {import('vite').Plugin}
 */
function noCacheMonkeyClient() {
  return {
    name: 'arca-command:no-cache-monkey-client',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.includes('vite-plugin-monkey')) {
          const setHeader = res.setHeader.bind(res);
          res.setHeader = (name, value) => setHeader(name, /^cache-control$/i.test(name) ? 'no-cache' : value);
        }
        next();
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  // 디버그 빌드: 개발 서버와 `vite build --mode debug`. 배포 빌드에서는 __DEBUG_BUILD__ 분기 코드가 빠진다
  const debug = command === 'serve' || mode === 'debug';
  return {
    server: {
      port: 3200,
    },
    // 자동화 시험용 서버(tools/dev-test.mjs)는 의존성 캐시를 따로 둔다.
    // 같은 캐시를 쓰면 포트만 달라도 설정이 바뀐 것으로 보고 사용자 서버(3200)의 캐시까지 다시 만든다
    cacheDir: process.env.AHA_VITE_CACHE_DIR || 'node_modules/.vite',
    build: {
      target: ['chrome117', 'firefox130'],
      // 배포·디버그 빌드 파일이 서로 지우지 않게 한다
      emptyOutDir: false,
    },
    define: {
      __BUILD_VERSION__: JSON.stringify(BUILD_VERSION),
      __DEBUG_BUILD__: JSON.stringify(debug),
      __REPO_URL__: JSON.stringify(REPO),
    },
    plugins: [
      noCacheMonkeyClient(),
      monkey({
        entry: 'src/main.js',
        // 개발 서버를 켜도 기본 브라우저에 설치 창을 띄우지 않는다. 설치는 `pnpm browser:install`로 시험 브라우저에만 한다
        server: { open: false },
        userscript: userscriptMeta({ version: BUILD_VERSION, debug }),
        build: {
          fileName: debug ? 'ArcaCommand.debug.user.js' : 'ArcaCommand.user.js',
          // 배포 빌드는 머리글만 담은 ArcaCommand.meta.js도 만든다 (@updateURL. Tampermonkey가 업데이트 확인 때 이것만 받는다)
          metaFileName: !debug,
          // 코드에서 쓴 GM_* API를 찾아 @grant에 자동으로 넣는다
          autoGrant: true,
        },
      }),
    ],
  };
});
