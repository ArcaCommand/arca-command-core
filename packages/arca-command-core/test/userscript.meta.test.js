import { describe, expect, it } from 'vitest';
import userscriptMeta, { HARNESS_INCLUDE } from '../userscript.meta.js';

describe('유저스크립트 헤더', () => {
  it('배포 빌드는 아카라이브에만 주입한다 (테스트 하네스 주소·로컬 주소 없음)', () => {
    const meta = userscriptMeta({ version: '1.0.0', debug: false });
    expect(meta.match).toEqual(['https://arca.live/b/*']);
    expect(meta).not.toHaveProperty('include');
    expect(JSON.stringify(meta)).not.toMatch(/127\.0\.0\.1|localhost|aha-harness/);
  });

  it('디버그 빌드는 브라우저 테스트 하네스 페이지에도 주입한다', () => {
    const meta = userscriptMeta({ version: '1.0.0', debug: true });
    expect(meta.match).toEqual(['https://arca.live/b/*']);
    expect(meta.include).toEqual([HARNESS_INCLUDE]);
  });
});
