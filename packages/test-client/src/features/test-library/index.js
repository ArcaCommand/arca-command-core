/* global __DEBUG_BUILD__ */
import { toWire } from 'arca-command-client/protocol';
import { client } from '../../client.js';
import { SCRIPT } from '../../variant.js';
import { log } from '../../platform/log.js';
import { drawBadge } from '../test-module/api.js';

/** 제공하는 서비스 이름 (B가 client.use로 쓴다) */
export const CALC = `${SCRIPT.id}/calc`;
const VERSION = '1.2.0';

/** 제공할 버전. 디버그 빌드에서는 사이트 localStorage `arca-command:debug-lib-version:<id>`로 바꾼다 (버전이 맞지 않는 경우 테스트) */
function version() {
  if (__DEBUG_BUILD__) {
    try {
      return localStorage.getItem(`arca-command:debug-lib-version:${SCRIPT.id}`) || VERSION;
    } catch {
      return VERSION;
    }
  }
  return VERSION;
}

/**
 * 테스트 라이브러리 (A): 다른 스크립트가 호출할 수 있는 서비스를 제공한다 (client.provide). 테스트 B의 /tbl이 쓴다.
 * 함수: add(두 수), echo(JSON 값을 그대로 + 호출한 스크립트), fail(던짐), hang(답하지 않음: 시간 초과·취소), file(이미지 파일)
 * 끄면(signal abort) 제공을 거두고, 쓰던 쪽은 `missing`이 된다.
 * @type {import('../index.js').Feature}
 */
export default {
  id: 'test-library',
  name: '테스트 라이브러리 제공',
  description: '다른 스크립트(테스트 B의 /tbl)가 호출하는 서비스 arca-command-test/calc를 제공한다. 끄면 제공을 거둔다.',
  pages: ['list', 'article', 'write', 'edit', 'other'],
  defaultEnabled: true,
  run({ signal }) {
    client.provide(
      {
        name: CALC,
        version: version(),
        description: '라이브러리 테스트용 계산',
        methods: {
          add: (a, b) => Number(a) + Number(b),
          echo(value) {
            return { value, from: this.from.name };
          },
          fail(message) {
            throw new Error(`calc.fail: ${message ?? '일부러 낸 오류'}`);
          },
          hang() {
            const sig = this.signal;
            return new Promise((_, reject) => {
              sig.addEventListener('abort', () => {
                log('calc.hang: 호출한 쪽이 거둠');
                reject(sig.reason);
              });
            });
          },
          async file() {
            return toWire(new File([await drawBadge('#3d5afe', 'L', 32)], 'calc.png', { type: 'image/png' }));
          },
        },
      },
      signal,
    );
  },
};
