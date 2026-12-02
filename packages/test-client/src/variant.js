/* global __TEST_VARIANT__ */

/**
 * 이 판의 스크립트 정보. A는 기능을 모두 쓰고, B는 스크립트가 여럿 이어질 때(안내 배너 합치기·설정 탭 순서·지연 로드)를 테스트한다.
 * id는 클라이언트 id·설정 탭 id·시작 지연 장치(debug-gate)의 키이고, log는 콘솔 접두어다 (tools/scripts.mjs와 같게).
 */
export const VARIANT = /** @type {'a' | 'b'} */ (__TEST_VARIANT__);

export const SCRIPT =
  VARIANT === 'b'
    ? { id: 'arca-command-test-b', name: '아카커맨드 테스트 B', log: '[ArcaCommandTestB]' }
    : { id: 'arca-command-test', name: '아카커맨드 테스트', log: '[ArcaCommandTest]' };
