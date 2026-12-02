/* global __DEBUG_BUILD__ */
import { toWire } from 'arca-command-client/protocol';
import { client } from '../client.js';
import { SCRIPT } from '../variant.js';
import { log } from '../platform/log.js';
import { drawBadge } from '../common/test-module/api.js';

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
 * signal이 abort되면 제공을 거두고, 쓰던 쪽은 `missing`이 된다. 설정 화면에는 항목이 없다(라이브러리 보기에만 보인다).
 * 디버그 빌드: 페이지의 `arca-command-test:library` 이벤트(detail: JSON `{ on: boolean }`)로 거두거나 다시 제공한다 (브라우저 테스트의 '사라지면 안내')
 * @param {AbortSignal} signal
 */
export default function testLibrary(signal) {
  /** @type {AbortController | null} */
  let current = null;
  const start = () => {
    const ac = new AbortController();
    current = ac;
    signal.addEventListener('abort', () => ac.abort(), { once: true, signal: ac.signal });
    provideCalc(ac.signal);
  };
  start();
  if (__DEBUG_BUILD__) {
    window.addEventListener(
      'arca-command-test:library',
      (e) => {
        let on = true;
        try {
          on = !!JSON.parse(String(/** @type {CustomEvent} */ (e).detail)).on;
        } catch {
          return;
        }
        if (on && !current) start();
        else if (!on && current) {
          current.abort();
          current = null;
        }
        log(`테스트 라이브러리 ${on ? '제공' : '거둠'}`);
      },
      { signal },
    );
  }
}

/** @param {AbortSignal} signal */
function provideCalc(signal) {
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
}
