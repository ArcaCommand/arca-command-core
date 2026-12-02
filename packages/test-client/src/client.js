/* global __BUILD_VERSION__ */
import { createClient } from 'arca-command-client';
import { debugGate } from './platform/debug-gate.js';
import { SCRIPT, VARIANT } from './variant.js';

/**
 * 이 테스트 스크립트의 아카커맨드 클라이언트. 기능은 아카커맨드와 이것으로만 이야기한다.
 * B는 A가 제공하는 라이브러리를 꼭 필요로 한다 (없거나 버전이 맞지 않으면 아카커맨드가 안내한다)
 */
export const client = createClient(
  {
    id: SCRIPT.id,
    name: SCRIPT.name,
    version: __BUILD_VERSION__,
    requires:
      VARIANT === 'b'
        ? [{ service: 'arca-command-test/calc', version: '1.0', name: '아카커맨드 테스트', installUrl: 'https://example.com/arca-command-test.user.js' }]
        : undefined,
  },
  // 테스트에서 이 스크립트가 늦게 뜨거나 없는 것을 모킹한다 (platform/debug-gate.js)
  { gate: debugGate(SCRIPT.id) },
);

if (import.meta.hot) import.meta.hot.dispose(() => client.close());
export { PAGE } from 'arca-command-client';
