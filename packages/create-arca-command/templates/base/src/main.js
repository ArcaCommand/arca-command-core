/* global __BUILD_VERSION__ */
import { GM_registerMenuCommand, GM_unregisterMenuCommand } from '$';
import { setupClientMenu, setupClientNotice } from 'arca-command-client';
import { createStore } from './platform/storage.js';
import { log, error } from './platform/log.js';
import { client } from './client.js';
import helloCommand from './commands/hello.js';
{{#ui}}
import helloboxCommand from './commands/hellobox.js';
{{/ui}}

/**
 * 등록할 명령어 (등록한 순서대로 설정 화면에 보인다). 새 명령어는 import 한 줄과 배열 항목 하나를 추가한다
 * @type {((signal: AbortSignal) => void)[]}
 */
const COMMANDS = [helloCommand{{#ui}}, helloboxCommand{{/ui}}];

/** 이번 실행 전체의 정리 신호. abort하면(HMR) 등록한 명령어와 명령어가 붙인 것을 모두 거둔다 */
const controller = new AbortController();

/**
 * 명령어를 등록한다. 등록은 바로 하고, 아카커맨드와 이어지면 클라이언트가 보낸다.
 * 켜기/끄기·세부 설정은 클라이언트와 아카커맨드가 맡는다(꺼진 명령어는 아카커맨드가 목록에서 뺀다).
 * 아카커맨드가 없으면 client.ready가 끝나지 않아 명령어가 쓰이지 않는다.
 * @param {AbortSignal} signal
 */
async function main(signal) {
  // Tampermonkey 메뉴: 이어지면 `설정`(이 스크립트), 아카커맨드가 없거나 버전이 맞지 않으면 안내
  setupClientMenu(client, { register: GM_registerMenuCommand, unregister: GM_unregisterMenuCommand, signal });
  // 화면 아래 안내 배너: 아카커맨드가 없거나 버전이 맞지 않으면 (다시 보지 않기는 이 스크립트의 저장소에)
  const notice = createStore('arca-command-notice');
  setupClientNotice(client, { never: { get: () => notice.get('never', false), set: (v) => notice.set('never', v) }, signal });

  for (const register of COMMANDS) {
    try {
      register(signal);
    } catch (e) {
      // 한 명령어의 오류가 다른 명령어 등록을 막지 않게 한다
      error('명령어 등록 오류', e);
    }
  }

  await client.ready;
  if (signal.aborted) return;
  log(`${__BUILD_VERSION__} 로드됨`, client.page);
}

main(controller.signal).catch((e) => error('시작 오류', e));

// 개발 서버: 코드를 고치면 페이지를 새로 고치지 않고 등록한 것을 거둔 뒤 새 코드로 다시 등록한다.
// 어느 모듈이 바뀌어도 변경이 이 파일까지 올라오므로 여기서 한 번에 받는다. 빌드에서는 import.meta.hot이 없어 빠진다
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    controller.abort();
    log('HMR: 명령어 정리');
  });
  import.meta.hot.accept();
}
