/**
 * 기능 목록(레지스트리). 새 기능은 import 한 줄과 배열 항목 하나를 추가한다.
 *
 * 기능 스펙:
 * @typedef {object} Feature
 * @property {string} id              폴더 이름과 같게 한다. 저장 키로도 쓴다
 * @property {string} name            설정 화면에 보일 이름
 * @property {string} description     설정 화면에 보일 한두 문장 설명
 * @property {string[]} pages         실행할 페이지 종류 (client.js의 PAGE 값, 아카커맨드가 판별한다)
 * @property {boolean} defaultEnabled 설정이 없을 때 켜져 있는지
 * @property {string[]} [requires]    가져다 쓰는 의존 모듈의 id (예: ['members']). 그 기능의 api.js만 import할 수 있다.
 *   적은 기능이 꺼져 있으면 실행하지 않는다 (library 기능은 늘 켜진 것으로 본다)
 * @property {boolean} [library]      의존 모듈인지. 스스로 켜고 끄지 않고, 설정 화면에는 명령어와 따로 `공통 설정`의 섹션으로 넘긴다(settings/index.js)
 * @property {FeatureAction[]} [actions] 설정 화면에서 누를 수 있는 동작 (값을 저장하지 않는 버튼)
 * @property {Place[]} [places] 명령어를 쓸 수 있는 곳. 설정 화면에 된다·안 된다로 보이고, 있으면 적용 화면(pages) 대신 이것만 보인다(명령어가 아닌 기능은 생략)
 * @property {FeatureOption[]} [options] 설정 화면에서 바꿀 수 있는 세부 설정
 * @property {(ctx: FeatureContext) => void | Promise<void>} [run] 없으면 실행할 것이 없는 기능이다 (library 기능 등)
 *
 * @typedef {object} FeatureContext
 * @property {typeof import('../client.js').client.page} page
 * @property {AbortSignal} signal 기능을 정리할 때(HMR, 설정에서 끄거나 세부 설정을 바꿀 때) abort된다.
 *   이벤트 핸들러는 `{ signal }`로 붙이고, 만든 화면 요소는 abort 때 지운다
 * @property {Record<string, any>} options 세부 설정 값 (`options`의 key → 값). 값이 바뀌면 기능을 정리하고 새 값으로 run()을 다시 호출한다
 *
 * 명령어를 쓸 수 있는 곳: body = 게시물 작성(글쓰기·글 수정 본문), comment = 댓글 작성(댓글창), palette = 명령어 입력(명령어 팔레트)
 * @typedef {'body' | 'comment' | 'palette'} Place
 *
 * 세부 설정:
 * @typedef {object} FeatureOption
 * @property {string} key           값의 이름 (ctx.options의 키)
 * @property {string} label         설정 화면에 보일 이름
 * @property {string} [description] 이름 아래 흐리게 보일 설명
 * @property {'toggle' | 'select'} type toggle: 켜기/끄기(boolean), select: choices 중 하나
 * @property {any} default
 * @property {{ value: string, label: string }[]} [choices] select의 선택지
 *
 * 설정 화면의 동작 버튼:
 * @typedef {object} FeatureAction
 * @property {string} key           버튼을 가리킬 이름
 * @property {string} label         버튼 글자
 * @property {string} [description] 버튼 옆에 흐리게 보일 설명
 * @property {string} [busyText]    실행 중에 아래 안내에 보일 글자
 * @property {() => Promise<string | void>} run 누르면 호출한다. 돌려준 글자를 안내에 보이고, 던지면 오류를 보인다
 */

import { VARIANT } from '../variant.js';
import listCommand from './list-command/index.js';
import gridCommand from './grid-command/index.js';
import asyncCommand from './async-command/index.js';
import resultCommand from './result-command/index.js';
import targetCommand from './target-command/index.js';
import panelCommand from './panel-command/index.js';
import uploadCommand from './upload-command/index.js';
import hostCommand from './host-command/index.js';
import testModule from './test-module/index.js';
import secondCommand from './second-command/index.js';
import testLibrary from './test-library/index.js';
import libraryCommand from './library-command/index.js';

/**
 * A: 아카커맨드의 기능을 모두 쓴다. 의존 모듈(test-module)은 쓰는 기능 뒤에 둔다. 라이브러리(test-library)를 제공한다.
 * B: 스크립트가 여럿 이어질 때를 보는 명령어와, A의 라이브러리를 쓰는 명령어(/tbl)
 * @type {Feature[]}
 */
export const features =
  VARIANT === 'b'
    ? [secondCommand, libraryCommand]
    : [listCommand, gridCommand, asyncCommand, resultCommand, targetCommand, panelCommand, uploadCommand, hostCommand, testLibrary, testModule];
