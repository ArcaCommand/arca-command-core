/* global __BUILD_VERSION__ */
import { GM_registerMenuCommand, GM_unregisterMenuCommand } from '$';
import { setupClientMenu, setupClientNotice } from 'arca-command-client';
import { createStore } from './platform/storage.js';
import { log, error } from './platform/log.js';
import { VARIANT } from './variant.js';
import { client } from './client.js';
import listCommand from './commands/list-command.js';
import gridCommand from './commands/grid-command.js';
import asyncCommand from './commands/async-command.js';
import resultCommand from './commands/result-command.js';
import targetCommand from './commands/target-command.js';
import panelCommand from './commands/panel-command.js';
import uploadCommand from './commands/upload-command.js';
import hostCommand from './commands/host-command.js';
import secondCommand from './commands/second-command.js';
import libraryCommand from './commands/library-command.js';
import testLibrary from './library/test-library.js';

/**
 * 등록할 명령어 (등록한 순서대로 설정 화면에 보인다).
 * A: 아카커맨드의 기능을 모두 쓴다. 공통 설정(common/test-module)은 client.js가 넘기고, 라이브러리(library/test-library)를 제공한다.
 * B: 스크립트가 여럿 이어질 때를 보는 명령어와, A의 라이브러리를 쓰는 명령어(/tbl)
 * @type {((signal: AbortSignal) => void)[]}
 */
const COMMANDS =
  VARIANT === 'b'
    ? [secondCommand, libraryCommand]
    : [listCommand, gridCommand, asyncCommand, resultCommand, targetCommand, panelCommand, uploadCommand, hostCommand];

/** 이번 실행 전체의 정리 신호. abort하면(HMR) 등록한 명령어·라이브러리를 모두 거둔다 */
const controller = new AbortController();

/**
 * 테스트 클라이언트: 아카커맨드에 이어지는 스크립트가 쓰는 구조(명령어·공통 설정·메뉴·안내 배너)를 그대로 갖고,
 * 명령어(commands/)로 arca-command-client의 기능을 모두 써 본다. 테스트 도구(tools/browser/command-check.mjs)가 이것으로 아카커맨드를 테스트한다.
 * 명령어는 바로 등록한다(아카커맨드와 이어지면 클라이언트가 보낸다). 켜기/끄기·세부 설정은 클라이언트와 아카커맨드가 맡는다.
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
  if (VARIANT === 'a') testLibrary(signal);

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
