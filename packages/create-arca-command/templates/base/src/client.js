/* global __BUILD_VERSION__ */
import { GM_getValue, GM_setValue } from '$';
import { createClient } from 'arca-command-client';
import { debugGate } from './platform/debug-gate.js';

/**
 * 이 스크립트({{displayName}})의 아카커맨드 클라이언트. 명령어 등록과 아카커맨드가 아는 것(페이지 종류·테마·이미지 업로드·토스트)을
 * 모두 이것으로 쓴다. 아카커맨드(명령어 엔진·아카라이브 지식)는 다른 스크립트라 메시지로만 이야기한다.
 * 설정 값(명령어 켜기/끄기·세부 설정·공통 설정)은 클라이언트가 이 스크립트의 GM 저장소에 저장한다.
 */
export const client = createClient(
  { id: '{{id}}', name: '{{displayName}}', version: __BUILD_VERSION__ },
  {
    // 디버그 빌드 테스트용: 이 스크립트가 늦게 뜨거나 없는 것을 모킹한다 (platform/debug-gate.js)
    gate: debugGate('{{id}}'),
    storage: { get: GM_getValue, set: GM_setValue },
    // 공통 설정 섹션: 여러 명령어가 함께 쓰는 설정을 설정 화면 맨 위 `공통 설정`에 보인다.
    // 섹션은 `src/common/<id>/index.js`가 `{ id, title, description, options, actions }`를 내보내고 여기에 넣는다.
    // 그 파일은 client.js를 import하지 않는다(서로 import하게 되므로). 값은 client.common(id).get()으로 읽는다
    common: [],
  },
);

if (import.meta.hot) import.meta.hot.dispose(() => client.close());
export { PAGE } from 'arca-command-client';
