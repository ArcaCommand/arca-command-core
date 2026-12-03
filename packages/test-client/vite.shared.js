import { defineConfig } from 'vite';
import monkey from 'vite-plugin-monkey';
import pkg from './package.json' with { type: 'json' };

/**
 * 테스트 클라이언트의 두 판(A·B) 빌드 설정. 코드는 같고 __TEST_VARIANT__만 다르다 (src/variant.js).
 * - A(vite.config.js): 아카커맨드의 기능을 모두 쓰는 테스트 스크립트
 * - B(vite.config.b.js): 스크립트가 여럿 이어질 때를 테스트하는 작은 스크립트
 * 배포하지 않는다. 테스트 서버(`pnpm dev:test`)로 테스트 브라우저에만 설치한다.
 */
const VARIANTS = {
  a: { name: 'ArcaCommandTest', title: '아카커맨드 테스트', port: 3230, file: 'ArcaCommandTest' },
  b: { name: 'ArcaCommandTestB', title: '아카커맨드 테스트 B', port: 3231, file: 'ArcaCommandTestB' },
};

/**
 * 개발 서버: `$`(GM API) 모듈을 브라우저가 오래 캐시하지 않게 한다 (아카커맨드 vite.config.js와 같은 까닭)
 * @returns {import('vite').Plugin}
 */
function noCacheMonkeyClient() {
  return {
    name: 'arca-command-test:no-cache-monkey-client',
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

/** @param {'a' | 'b'} variant */
export function testClientConfig(variant) {
  const v = VARIANTS[variant];
  return defineConfig(({ command, mode }) => {
    const debug = command === 'serve' || mode === 'debug';
    return {
      server: { port: v.port },
      // 두 판이 같은 폴더에서 함께 뜨므로 의존성 캐시를 판마다 나눈다 (테스트 서버는 ACC_VITE_CACHE_DIR로 따로)
      cacheDir: `${process.env.ACC_VITE_CACHE_DIR || 'node_modules/.vite'}-${variant}`,
      build: {
        target: ['chrome117', 'firefox130'],
        emptyOutDir: false,
      },
      define: {
        __BUILD_VERSION__: JSON.stringify(pkg.version),
        __DEBUG_BUILD__: JSON.stringify(debug),
        __TEST_VARIANT__: JSON.stringify(variant),
      },
      plugins: [
        noCacheMonkeyClient(),
        monkey({
          entry: 'src/main.js',
          server: { open: false },
          userscript: {
            name: v.name,
            namespace: 'LeKAKiD',
            author: 'LeKAKiD',
            license: 'MIT',
            version: pkg.version,
            description: `${v.title}: 아카커맨드의 기능을 테스트하는 클라이언트 스크립트 (배포하지 않음)`,
            match: ['https://arca.live/b/*'],
            // 브라우저 테스트 하네스 페이지 (아카커맨드 userscript.meta.js의 HARNESS_INCLUDE와 같게)
            include: ['http://127.0.0.1:*/b/acc-harness*'],
            'run-at': 'document-idle',
            grant: [],
          },
          build: {
            fileName: `${v.file}.debug.user.js`,
            autoGrant: true,
          },
        }),
      ],
    };
  });
}
