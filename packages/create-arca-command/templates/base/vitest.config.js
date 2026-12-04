import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

/**
 * 유닛 테스트 (`{{pmRun}} test`). vite.config.js의 monkey 플러그인 없이 Node에서 돌린다.
 * - `$`(GM API)는 메모리에 저장하는 가짜 모듈(tools/test/gm-mock.js)로 바꾼다
 * - DOM이 필요한 테스트는 파일 맨 위에 `// @vitest-environment happy-dom`을 적고 happy-dom을 devDependencies에 더한다
 */
export default defineConfig({
  resolve: {
    alias: { $: fileURLToPath(new URL('./tools/test/gm-mock.js', import.meta.url)) },
  },
  define: {
    __DEBUG_BUILD__: 'false',
    __BUILD_VERSION__: '"test"',
  },
  test: {
    include: ['src/**/*.test.js'],
    environment: 'node',
    restoreMocks: true,
  },
});
