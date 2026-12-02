import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// 유닛 테스트 (`pnpm test`). 브라우저·아카라이브 없이 Node에서 돈다.
// 빌드 상수는 디버그 빌드 값으로 두고, `$`(GM API)는 메모리에 값을 두는 가짜 모듈로 바꾼다
export default defineConfig({
  define: {
    __BUILD_VERSION__: JSON.stringify('0.0.0-test'),
    __DEBUG_BUILD__: JSON.stringify(true),
    __REPO_URL__: JSON.stringify('https://github.com/ArcaCommand/arca-command-core'),
  },
  resolve: {
    alias: { $: fileURLToPath(new URL('./tools/test/gm.js', import.meta.url)) },
  },
  test: {
    include: ['packages/*/test/**/*.test.js'],
  },
});
