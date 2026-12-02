/* global __BUILD_VERSION__ */
import { GM_registerMenuCommand, GM_unregisterMenuCommand } from '$';
import { setupClientMenu, setupClientNotice } from 'arca-command-client';
import { createStore } from './platform/storage.js';
import { log, error } from './platform/log.js';
import { dropRemovedFeatureValues, getFeatureOptions, isFeatureEnabled, onSettingsChange } from './settings/store.js';
import { features } from './features/index.js';
import { setupSettings } from './settings/index.js';
import { client } from './client.js';

/** 이번 실행 전체의 정리 신호. abort하면(HMR) 모든 기능과 등록한 명령어·설정 탭을 거둔다 */
const controller = new AbortController();

/**
 * 테스트 클라이언트: 아카커맨드에 이어지는 스크립트가 쓰는 구조(기능 목록·설정 탭·메뉴·안내 배너)를 그대로 갖고,
 * 기능(features/)으로 arca-command-client의 기능을 모두 써 본다. 테스트 도구(tools/browser/split-check.mjs)가 이것으로 아카커맨드를 테스트한다.
 * 아카커맨드와 이어지면 켜진 기능을 실행한다. 아카커맨드가 없으면 client.ready가 끝나지 않아 아무것도 실행하지 않는다.
 * @param {AbortSignal} signal
 */
async function main(signal) {
  // Tampermonkey 메뉴: 이어지면 `설정`(이 스크립트의 탭), 아카커맨드가 없거나 버전이 맞지 않으면 안내
  setupClientMenu(client, { register: GM_registerMenuCommand, unregister: GM_unregisterMenuCommand, signal });
  // 화면 아래 안내 배너: 아카커맨드가 없거나 버전이 맞지 않으면 (다시 보지 않기는 이 스크립트의 저장소에)
  const notice = createStore('arca-command-notice');
  setupClientNotice(client, { never: { get: () => notice.get('never', false), set: (v) => notice.set('never', v) }, signal });
  await client.ready;
  if (signal.aborted) return;
  const { page } = client;
  log(`${__BUILD_VERSION__} 로드됨`, page);

  /** 실행 중인 기능의 정리 신호와 실행할 때 쓴 세부 설정. 설정에서 끄면 그 기능만 abort한다
   * @type {Map<string, { ac: AbortController, options: string }>} */
  const running = new Map();
  /** 기능을 차례대로 켜고 끄는 중인 작업. 겹치지 않게 이어 붙인다 */
  let queue = Promise.resolve();

  /** 실행할 기능인지: 켜져 있고, 가져다 쓰는 의존 모듈(requires)도 모두 켜져 있다 @param {import('./features/index.js').Feature} feature */
  function wanted(feature) {
    if (!feature.run || !isFeatureEnabled(feature)) return false;
    return (feature.requires ?? []).every((id) => {
      const dep = features.find((f) => f.id === id);
      return !!dep && isFeatureEnabled(dep);
    });
  }

  async function start(feature) {
    const ac = new AbortController();
    signal.addEventListener('abort', () => ac.abort(), { once: true, signal: ac.signal });
    const options = getFeatureOptions(feature);
    running.set(feature.id, { ac, options: JSON.stringify(options) });
    try {
      await feature.run({ page, signal: ac.signal, options });
      log(`기능 실행: ${feature.id}`);
    } catch (e) {
      // 한 기능의 오류가 다른 기능 실행을 막지 않게 한다
      error(`기능 오류: ${feature.id}`, e);
    }
  }

  function stop(feature) {
    running.get(feature.id)?.ac.abort();
    running.delete(feature.id);
    log(`기능 정리: ${feature.id}`);
  }

  /** 설정과 실행 상태를 맞춘다. 목록 순서대로 켜고, 꺼진 기능은 정리하고, 세부 설정이 바뀐 기능은 다시 실행한다 */
  function sync() {
    queue = queue.then(async () => {
      for (const feature of features) {
        if (signal.aborted) return;
        if (!feature.pages.includes(page.type)) continue;
        const want = wanted(feature);
        const cur = running.get(feature.id);
        if (want && cur && cur.options !== JSON.stringify(getFeatureOptions(feature))) stop(feature);
        if (want && !running.has(feature.id)) await start(feature);
        else if (!want && cur) stop(feature);
      }
    });
  }

  dropRemovedFeatureValues(features);
  sync();
  // 설정 화면(이 탭·다른 탭)에서 바꾸면 새로 고치지 않고 바로 반영한다
  onSettingsChange(sync, signal);
  setupSettings({ features, page, signal });
}

main(controller.signal).catch((e) => error('시작 오류', e));

// 개발 서버: 코드를 고치면 페이지를 새로 고치지 않고 기능을 정리한 뒤 새 코드로 다시 실행한다.
// 어느 모듈이 바뀌어도 변경이 이 파일까지 올라오므로 여기서 한 번에 받는다. 빌드에서는 import.meta.hot이 없어 빠진다
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    controller.abort();
    log('HMR: 기능 정리');
  });
  import.meta.hot.accept();
}
