/* global __BUILD_VERSION__ */
import { GM_getValue, GM_setValue } from '$';
import { createClient } from 'arca-command-client';
import { debugGate } from './platform/debug-gate.js';
import { SCRIPT, VARIANT } from './variant.js';
import testModule from './common/test-module/index.js';

/** 쓸 수 있는 곳의 이름과 풀이 (엔진 기본 이름 대신 아카라이브 화면 이름으로) */
const PLACE_LABELS = {
  body: { label: '게시물 작성', title: '글쓰기·글 수정 화면의 본문' },
  comment: { label: '댓글 작성', title: '글 보기 화면의 댓글창' },
  palette: { label: '명령어 입력', title: '입력 필드가 아닌 곳에서 / 를 누르면 뜨는 명령어 팔레트 (모든 화면)' },
};

/**
 * 이 테스트 스크립트의 아카커맨드 클라이언트. 명령어는 아카커맨드와 이것으로만 이야기한다.
 * 설정 값(명령어 켜기/끄기·세부 설정·공통 설정)은 클라이언트가 이 스크립트의 GM 저장소에 저장한다.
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
  {
    // 테스트에서 이 스크립트가 늦게 뜨거나 없는 것을 모킹한다 (platform/debug-gate.js)
    gate: debugGate(SCRIPT.id),
    storage: { get: GM_getValue, set: GM_setValue },
    placeLabels: PLACE_LABELS,
    // A만 공통 설정을 둔다
    common: VARIANT === 'a' ? [testModule] : [],
  },
);

if (import.meta.hot) import.meta.hot.dispose(() => client.close());
export { PAGE } from 'arca-command-client';
