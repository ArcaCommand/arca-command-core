/* global __BUILD_VERSION__ */
import { log, error } from './platform/log.js';
import { debugGate } from './platform/debug-gate.js';
import { startHost } from './host.js';

/**
 * 아카커맨드 진입점. 명령어 엔진을 아카라이브에 맞춰 시작한다(host.js). 명령어는 다른 스크립트가 arca-command-client로 등록한다.
 * abort하면(HMR) 엔진과 처리기를 모두 거둔다
 */
const controller = new AbortController();

// 디버그 빌드 시험용: 아카커맨드가 늦게 뜨거나 없는 것을 흉내 낸다 (platform/debug-gate.js)
debugGate('arca-command').then((open) => {
  if (!open || controller.signal.aborted) return;
  try {
    startHost(controller.signal);
    log(`${__BUILD_VERSION__} 로드됨`);
  } catch (e) {
    error('시작 오류', e);
  }
});

// 개발 서버: 코드를 고치면 페이지를 새로 고치지 않고 엔진을 정리한 뒤 새 코드로 다시 시작한다.
// 어느 모듈이 바뀌어도 변경이 이 파일까지 올라오므로 여기서 한 번에 받는다. 이어진 스크립트는 새 ready를 받고 등록을 다시 보낸다
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    controller.abort();
    log('HMR: 아카커맨드 정리');
  });
  import.meta.hot.accept();
}
