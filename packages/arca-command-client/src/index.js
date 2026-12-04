import { PROTOCOL, TO_HOST, TO_CLIENT, PAGE, LIBRARY_SERVICE, TRANSFORM_SERVICE, send, listen, errorText, toWire, serviceScript, parseVersion, versionText, sendAnnounce, listenAnnounce } from './protocol.js';
import { version as CLIENT_VERSION } from '../package.json';
import { createSettingStore, commonKey } from './store.js';

/**
 * 아카커맨드 클라이언트. 아카커맨드(명령어 엔진을 가진 스크립트)에 명령어를 등록하고, 아카커맨드가 아는 것
 * (페이지 종류·사이트 테마·이미지 업로드·토스트)를 받아 쓴다. 다른 스크립트(서드파티 포함)는 이 폴더만 가져다 쓴다.
 * 이 폴더 밖은 import하지 않는다(따로 패키지로 배포한다).
 *
 * 스크립트 사이에는 함수를 넘길 수 없어서, 등록한 정의의 함수(suggest·enter·pick·run 등)는 이쪽에 두고
 * 아카커맨드가 메시지로 호출한다(protocol.js). 그래서 후보(Candidate)·결과(Result)·value는 JSON으로 옮길 수 있는 값이어야 한다.
 *
 * 아카커맨드가 늦게 떠도, 다시 떠도(개발 중 HMR) 등록한 것을 다시 보낸다. 아카커맨드가 없으면 ready가 끝나지 않는다.
 *
 * 설정: 명령어는 자기 설정(defaultEnabled·options·actions)을 들고 등록한다. 설정 화면은 아카커맨드가 그리고,
 * 값은 이 클라이언트가 스크립트의 저장소(createClient의 storage)에 저장한다(store.js). 꺼진 명령어는 등록한 채로 두고
 * 아카커맨드가 목록에서 뺀다. 명령어는 세부 설정 값을 콜백의 ctx.options로 매번 받는다.
 * 명령어로 켜 두는 기능이 있으면 registerCommand가 돌려준 핸들의 enabled·onEnabled로 명령어가 꺼진 것을 알고 기능도 끈다.
 * 명령어와 따로 스크립트 전체에 걸리는 공통 설정은 createClient의 common으로 넘기고 client.common(id)로 읽는다.
 *
 * 라이브러리: 스크립트끼리 실행 중에 호출할 수 있는 서비스를 주고받는다(provide·use). 메시지는 늘 아카커맨드를 거친다.
 * 아카커맨드가 이름의 주인(먼저 등록한 스크립트)·지연 로드·사라짐·버전을 맡고, 필요한 라이브러리가 없으면 안내한다.
 *
 * 입력 변환: 입력 필드에 친 글자를 그 자리에서 바꾸는 기능(마크다운 입력 모드 등)은 키를 직접 받지 않고 registerTransform으로 등록한다.
 * 등록해 둔 동안 아카커맨드가 사용자가 친 글자마다 transform을 부르고, 돌려준 결과대로 글자를 바꾼다.
 */

export { PAGE };

/**
 * @typedef {'body' | 'comment' | 'palette'} Place
 *
 * @typedef {object} CommandDef  명령어 정의. 스펙은 아카커맨드의 command/registry.js CommandDef와 같고, 아래만 다르다.
 *   - suggest는 Promise를 돌려줘도 된다
 *   - enter 함수와 pick의 ctx는 FieldContext(아래)다
 *   - 후보의 picture는 이미지를 찾을 글자(예: 사진 주소)이고, 이미지는 정의의 picture(key)가 준다
 * @property {string} name
 * @property {string[]} [aliases]
 * @property {Place[]} places
 * @property {string} description
 * @property {string} [title]  설정 화면에 보일 이름 (예: '트위터 링크'). 없으면 `/<name>`
 * @property {string} [paletteDescription]
 * @property {string} [glyph]
 * @property {string} [usage]
 * @property {{ label: string, type?: string }} [args]
 * @property {{ key: string, description: string, value?: string }[]} [flags]
 * @property {boolean} [optionalArgs]
 * @property {boolean} [noArgs]
 * @property {{ title?: string, placeholder?: string, empty?: string, verb?: string, ctrlEnter?: string }} [list]
 * @property {(ctx: { args: string, flags: Record<string, true | string>, view: 'list' | 'grid' | 'palette', options: Record<string, any> }) => SuggestResult | Promise<SuggestResult>} [suggest]
 * @property {'list' | 'grid' | ((ctx: FieldContext) => Result)} [enter]
 * @property {(choice: Candidate, ctx: FieldContext) => Result} [pick]
 * @property {(ctx: { args: string, flags: Record<string, true | string>, choice?: Candidate, options: Record<string, any> }) => void | Promise<void>} [run]
 * @property {(key: string) => Promise<Blob | null>} [picture]  후보의 picture 글자로 이미지(JPEG·PNG 등)를 준다
 * @property {boolean} [defaultEnabled]  설정이 없을 때 켜져 있는지 (기본 true)
 * @property {OptionDef[]} [options]      설정 화면에서 바꿀 수 있는 세부 설정. 값은 콜백의 ctx.options로 받는다
 * @property {ActionDef[]} [actions]      설정 화면에서 누를 수 있는 동작 버튼
 *
 * @typedef {import('./store.js').OptionDef} OptionDef
 * @typedef {import('./store.js').SettingStorage} SettingStorage
 *
 * @typedef {object} ActionDef  설정 화면의 동작 버튼 (값을 저장하지 않는다)
 * @property {string} key           버튼을 가리킬 이름
 * @property {string} label         버튼 글자
 * @property {string} [description] 버튼 옆에 흐리게 보일 설명
 * @property {string} [busyText]    실행 중에 아래 안내에 보일 글자
 * @property {() => Promise<string | void> | string | void} run 누르면 호출한다. 돌려준 글자를 안내에 보이고, 던지면 오류를 보인다
 *
 * @typedef {object} CommonSection  공통 설정의 섹션 하나 (명령어와 따로 스크립트 전체에 걸린다. 켜고 끄지 않는다)
 * @property {string} id            client.common(id)로 읽는다. 저장 키는 `common:<id>`
 * @property {string} [title]
 * @property {string} [description]
 * @property {OptionDef[]} [options]
 * @property {ActionDef[]} [actions]
 *
 * @typedef {Candidate[] | { groups: { name: string, candidates: Candidate[] }[] } | { hint: string }} SuggestResult
 *
 * @typedef {object} Candidate
 * @property {string} label
 * @property {string} [title]
 * @property {string} [detail]
 * @property {string} [chip]
 * @property {[number, number] | null} [hit]
 * @property {string} [glyph]
 * @property {string} [picture]  이미지를 찾을 글자. 정의의 picture(key)로 받아 glyph 대신 그린다 (받기 전·없으면 glyph)
 * @property {unknown} value     JSON으로 옮길 수 있는 값
 * @property {Candidate[]} [options]
 *
 * 명령어 결과. write.html 안의 `<span data-caret></span>` 자리에 커서를 둔다(없으면 넣은 것 뒤).
 * html이 인라인 요소(<strong> 등)로 끝나면 이어 친 글자는 그 요소 밖에 들어간다
 * @typedef {void | { write: string | { html: string, text: string } } | { remove: true } | { open: 'list' | 'grid' }} ResultValue
 * @typedef {ResultValue | Promise<ResultValue>} Result
 *
 * @typedef {object} FieldContext
 * @property {string} name   친 이름 (별명일 수도 있다)
 * @property {string} args
 * @property {Record<string, true | string>} flags
 * @property {boolean} rich  HTML을 넣을 수 있는 칸인지
 * @property {boolean} ctrl  Ctrl+Enter로 골랐는지
 * @property {string} text   명령어 글자 (`/`부터 커서까지)
 * @property {Record<string, any>} options  이 명령어의 세부 설정 값
 * @property {() => CommandTarget | null} target
 *   입력 필드를 직접 다룰 때만: 명령어 글자의 자리. 호출한 그때(동기)의 커서로 찾는다. 커서가 옮겨졌으면 null
 *
 * @typedef {object} CommandTarget  명령어 글자의 자리 (페이지 DOM은 스크립트끼리 함께 본다)
 * @property {HTMLElement} field  입력 필드 (본문 contenteditable 또는 댓글창 textarea)
 * @property {Node} node          글자가 든 노드 (본문은 텍스트 노드, 댓글창은 textarea)
 * @property {number} start       `/` 위치
 * @property {number} end         명령어 끝 위치
 * @property {() => boolean} intact  명령어 글자가 아직 그 자리에 그대로 있는지
 * @property {() => boolean} remove  명령어 글자를 지운다 (그대로일 때만, 실행 취소 가능)
 * @property {() => void} caretToEnd 포커스를 돌려주고 커서를 명령어 뒤로 (글자가 바뀌었으면 포커스만)
 *
 * @typedef {object} TransformDef  입력 변환 (registerTransform). 등록해 둔 동안 사용자가 친 글자마다 아카커맨드가 transform을 부른다
 * @property {('body' | 'comment')[]} places  쓸 곳
 * @property {string[]} [triggers]  이 글자(한 글자씩)를 쳤을 때만 부른다. 없으면 친 글자마다 (메시지가 오가므로 되도록 적는다)
 * @property {boolean} [deletes]  본문에서 인라인 서식(굵게·기울임·취소선·링크) 끝에 커서를 두고 Backspace를 쳤을 때도 부른다(ctx.inputType 'delete', triggers와 상관없이).
 *   결과로 { unwrap }을 돌려주면 서식을 마크다운 글자로 푼다. client.supports('transformUnwrap')가 거짓인 옛 아카커맨드는 이 표시를 무시한다
 * @property {(ctx: TransformContext) => TransformResult | Promise<TransformResult>} transform
 *
 * @typedef {object} TransformContext
 * @property {string} before     커서 앞 같은 줄의 글자 (본문은 커서가 있는 텍스트 노드 안만, 길면 뒤의 500자만). 방금 친 글자가 끝에 있다.
 *   본문의 nbsp는 공백으로 바꿔 넘긴다
 * @property {boolean} lineStart before가 줄 처음부터인지 (`# ` 같은 줄 처음 문법을 볼 때)
 * @property {boolean} lineEnd   커서 뒤에 그 줄의 내용이 없는지 (line 결과는 lineStart·lineEnd가 둘 다 참일 때만 받는다)
 * @property {boolean} rich      HTML을 넣을 수 있는 칸인지
 * @property {string} data       방금 친 글자
 * @property {string | null} block 커서가 든 줄 요소의 태그 (소문자. 'p'·'div'·'li'·'h1'~'h6'·'blockquote'·'pre'·'summary').
 *   줄 요소 밖이거나 댓글창이면 null. 커서가 코드 블록(pre) 안이면 before·lineStart·lineEnd는 pre 안의 지금 줄(앞의 줄바꿈 뒤부터) 기준이다.
 *   아카커맨드가 이것을 아는지는 client.supports('transformExit')로 본다 (모르면 늘 null)
 * @property {'insert' | 'delete'} inputType  글자를 쳤으면 'insert', 인라인 서식 끝에서 Backspace를 쳤으면 'delete' (deletes인 변환만, 본문만).
 *   delete면 before는 그 줄 처음부터 커서까지의 글자(줄 안의 서식을 넘어, 길면 뒤의 500자만)이고 data는 ''이다.
 *   옛 아카커맨드(client.supports('transformUnwrap')가 거짓)는 늘 'insert'
 * @property {InlineInfo | null} inline  delete일 때 커서 바로 앞에서 끝나는 인라인 서식 요소. 겹친 서식(<strong><em>글</em></strong>)이면 커서에 가장 가까운 안쪽 요소 하나. insert면 null
 *
 * @typedef {object} InlineInfo
 * @property {'strong' | 'em' | 's' | 'a'} tag  b는 strong, i는 em, strike·del은 s로 맞춘다
 * @property {string} text    요소 안의 글자
 * @property {string} [href]  링크(a)의 href (a에만)
 *
 * 입력 변환 결과. 없으면 바꾸지 않는다
 * - { length, write }: before 끝의 length자를 바꿔 쓴다 (문자열은 글자, { html, text }는 본문에 html·댓글창에 text).
 *   html 안의 `<span data-caret></span>` 자리에 커서를 둔다(없으면 넣은 것 뒤). html이 인라인 요소(<strong> 등)로 끝나면 이어 친 글자는 그 요소 밖에 들어간다
 * - { length, block }: before 끝의 length자를 지우고 그 줄을 block 모양으로 바꾼다 (본문만)
 * - { line }: 커서가 있는 줄 전체를 본문은 line.html(블록 요소도 된다. 예: <details>)로, 댓글창은 line.text로 바꾼다.
 *   html 안의 `<span data-caret></span>` 자리에 커서를 둔다. 바꾼 블록이 본문의 마지막이면 뒤에 빈 줄을 둔다.
 *   줄에 친 문법 말고 다른 내용이 있으면 바꾸지 않는다 (lineStart·lineEnd)
 * - { length, exit: true }: before 끝의 length자를 지우고 커서가 든 블록(코드 블록, 목록 항목이면 그 목록, 그 밖의 줄은 그 줄) 바로 뒤의
 *   빈 줄로 커서를 옮긴다(없으면 `<p><br></p>`를 둔다). 지워서 그 줄이 비면 줄도 없애고(코드 블록은 끝에 빈 줄을 남기지 않는다),
 *   블록이 통째로 비면 블록도 지운다. 실행 취소 한 번에 바꾸기 전으로 돌아간다. 본문만 (댓글창·줄 요소 밖에서는 아무것도 하지 않는다).
 *   client.supports('transformExit')가 거짓인 옛 아카커맨드는 이 결과를 버린다
 * - { unwrap: { open, close } }: inputType이 'delete'일 때만 받는다. 커서 앞에서 끝나는 그 서식 요소(ctx.inline)를 벗기고(안의 자식 노드·안쪽 서식은 그대로)
 *   앞에 open, 뒤에 close 글자를 넣고 커서를 close 뒤에 둔다. 지운 한 글자는 close의 마지막 글자로 친다
 *   (예: strong → { open: '**', close: '*' }, 링크 → { open: '[', close: '](https://주소' }). 실행 취소 한 번에 벗기기 전으로 돌아간다.
 *   결과가 없으면 아카커맨드가 평소처럼 한 글자를 지운다
 * @typedef {null | undefined | { length: number, write: string | { html: string, text: string } }
 *   | { length: number, block: 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'blockquote' | 'pre' | 'ul' | 'ol' }
 *   | { line: { html: string, text: string } } | { length: number, exit: true } | { unwrap: { open: string, close: string } }} TransformResult
 *
 * @typedef {object} HostInfo
 * @property {{ type: string, channel: string | null, articleId: string | null }} page
 * @property {boolean} dark
 * @property {string} hostAttribute
 * @property {string[]} [services]  호스트가 가진 기능 (toast·upload 등). 없으면(옛 아카커맨드) 모두 있는 것으로 본다
 *
 * @typedef {object} ScriptInfo  이 스크립트 (createClient의 info)
 * @property {string} id       스크립트 id. 제공하는 서비스 이름의 앞부분이 된다 (`<id>/<서비스>`)
 * @property {string} name     설정 탭·안내에 보일 이름
 * @property {string} version
 * @property {Requirement[]} [requires]  꼭 있어야 하는 라이브러리. 없거나 버전이 맞지 않으면 아카커맨드가 안내 배너·설정 화면에 알린다
 *
 * @typedef {object} Requirement  필요한 라이브러리 하나
 * @property {string} service      서비스 이름 (`<스크립트 id>/<서비스>`)
 * @property {string | number} [version]  필요한 버전 (`'1.2'`: 1.2.0 이상 2.0.0 미만. 0.x는 minor까지 같아야 한다)
 * @property {string} [name]       안내에 보일 이름 (제공하는 스크립트 이름 등. 없으면 서비스 이름)
 * @property {string} [installUrl] 안내의 [설치하기]가 열 주소
 *
 * @typedef {object} ServiceDef  제공하는 서비스 (provide)
 * @property {string} name         `<이 스크립트 id>/<서비스>`. 앞부분이 info.id와 다르면 받지 않는다
 * @property {string | number} version  semver (`'1.2.0'`) 또는 정수 (`2` = 2.0.0). 하위 호환되지 않게 바꾸면 major를 올린다
 * @property {string} [description] 설정 화면에 보일 설명
 * @property {Record<string, (this: ServiceContext, ...args: any[]) => unknown>} methods
 *   호출할 수 있는 함수. 인자와 돌려주는 값(Promise면 끝난 값)은 JSON으로 옮길 수 있는 값만 (파일은 protocol의 toWire·fromWire).
 *   던지거나 거절하면 호출한 쪽이 그 오류 글자로 거절된다. 호출한 사정(ServiceContext)은 this로 받는다 (일반 function으로 쓸 때)
 *
 * @typedef {object} ServiceContext
 * @property {AbortSignal} signal  호출한 쪽이 취소했거나 시간이 넘으면 abort된다
 * @property {{ id: string, name: string }} from  호출한 스크립트 (스스로 알린 것이라 믿지 않는다)
 *
 * 서비스 상태 (use)
 * - waiting: 아직 모른다 (아카커맨드와 이어지기 전, 다시 이어지는 중)
 * - ready: 쓸 수 있다
 * - missing: 제공하는 스크립트가 없다 (늦게 뜰 수 있어 call은 기다린다)
 * - version: 제공하는 스크립트의 버전이 맞지 않는다
 * - unsupported: 아카커맨드가 라이브러리를 모른다 (아카커맨드 업데이트 필요)
 * @typedef {'waiting' | 'ready' | 'missing' | 'version' | 'unsupported'} ServiceStatus
 *
 * @typedef {object} CallOptions
 * @property {number} [timeout]   기다림과 실행을 합친 시간 (ms, 기본 10000, 0이면 무한)
 * @property {AbortSignal} [signal]
 * @property {boolean} [wait]     아직 없으면 생길 때까지 기다릴지 (기본 true. false면 바로 거절)
 *
 * 아카커맨드와 이어진 상태
 * - waiting: 아직 아카커맨드를 만나지 못했다 (없거나 늦게 뜬다, HMR로 다시 뜨는 중)
 * - ready: 이어졌다
 * - mismatch: 아카커맨드는 있지만 프로토콜 버전이 달라 연결하지 않았다 (client.mismatch에 두 버전과 그 아카커맨드)
 * @typedef {'waiting' | 'ready' | 'mismatch'} Status
 */
export { setupClientMenu } from './menu.js';
export { setupClientNotice, NOTICE_EVENT, ARCA_COMMAND_INSTALL_URL } from './notice.js';
export { THEME_CSS, NOTICE_CSS, NOTICE_ICONS, KEY_HINT_CSS, renderKeyHint, stopKeyLeaks } from './theme.js';

/**
 * @param {ScriptInfo} info 이 스크립트 (설정 화면과 로그에 보인다. requires: 필요한 라이브러리)
 * @param {{ gate?: Promise<boolean>, storage?: SettingStorage, common?: CommonSection[] }} [options]
 *   gate: 이것이 true로 끝난 뒤에 아카커맨드와 연결하기 시작한다 (false면 연결하지 않는다). 테스트에서 스크립트가 늦게 뜨는 것을 모킹할 때 쓴다
 *   storage: 설정 값을 저장할 함수 ({ get: GM_getValue, set: GM_setValue }). 없으면 메모리에만 둔다
 *   common: 공통 설정 섹션. 설정 화면의 명령어 목록 맨 위 `공통 설정` 하나에 모아 보인다
 */
export function createClient(info, { gate = Promise.resolve(true), storage, common = [] } = {}) {
  const store = createSettingStore(storage);
  for (const [i, sec] of common.entries()) {
    if (!sec?.id || common.findIndex((x) => x.id === sec.id) !== i) throw new Error(`공통 설정 섹션 id가 없거나 겹칩니다: ${sec?.id}`);
  }
  /** 공통 설정이 바뀌면 부를 것 (섹션 id → 함수) @type {Map<string, Set<() => void>>} */
  const commonListeners = new Map();
  const me = `${info.id}#${Math.random().toString(36).slice(2, 10)}`;
  const ac = new AbortController();
  /** 지금 이어진 호스트 id @type {string | null} */
  let hostId = null;
  /** @type {HostInfo | null} */
  let host = null;
  /** @type {Status} */
  let status = 'waiting';
  /** 프로토콜 버전이 다른 아카커맨드를 만났을 때 두 버전과 그 아카커맨드 @type {{ host: number, client: number, name: string, version: string } | null} */
  let mismatch = null;
  /** hello를 보낸(버전이 같은) 호스트 id. 이 호스트의 ready만 받는다 @type {string | null} */
  let helloTo = null;
  /** gate가 열려 아카커맨드를 찾기 시작했는지 (reconnect는 그 뒤에만) */
  let started = false;
  /** @type {Set<(s: Status) => void>} */
  const statusListeners = new Set();
  /** @param {Status} next */
  function setStatus(next) {
    if (status === next) return;
    status = next;
    for (const fn of statusListeners) {
      try {
        fn(next);
      } catch (e) {
        console.error(`[${info.name}]`, e);
      }
    }
  }
  /** 없는 기능이라 이미 안내한 것 @type {Set<string>} */
  const warnedMissing = new Set();
  /** @type {(info: HostInfo) => void} */
  let resolveReady = () => {};
  /** @type {Promise<HostInfo>} */
  const ready = new Promise((r) => (resolveReady = r));

  /**
   * 등록한 것 (키 → 정의). 새 호스트를 만나면 모두 다시 보낸다
   * @typedef {{ kind: 'use', name: string, version?: string | number, state: { status: ServiceStatus, version?: string, provider?: { id: string, name: string, version: string } }, listeners: Set<() => void> }} UseReg
   * @typedef {{ kind: 'command', def: CommandDef, listeners: Set<(enabled: boolean) => void> }} CommandReg
   * @type {Map<string, CommandReg | { kind: 'provide', def: ServiceDef } | { kind: 'transform', def: TransformDef } | UseReg>}
   */
  const regs = new Map();
  let nextKey = 0;
  /** 호스트에 호출한 것 @type {Map<number, { resolve: (v: any) => void, reject: (e: Error) => void, onProgress?: (v: any) => void }>} */
  const pending = new Map();
  let nextCall = 0;

  const post = (msg) => send(TO_HOST, { ...msg, c: me });
  /** 이 스크립트를 알린다. 공통 설정과 그 지금 값도 싣는다 */
  const hello = () => post({ t: 'hello', info, settings: { common: common.map(sectionData), commonState: commonState() } });

  /** 명령어가 켜져 있는지 @param {CommandDef} d */
  const enabledOf = (d) => store.enabled(d.name, d.defaultEnabled !== false);
  /** 명령어의 설정 값 (설정 화면에 보낸다) @param {CommandDef} d */
  const commandState = (d) => ({ enabled: enabledOf(d), values: store.values(d.name, d.options), custom: store.custom(d.name, d.options) });
  /** 공통 설정의 값 (섹션 id → 값) */
  const commonState = () => Object.fromEntries(common.map((s) => [s.id, { values: store.values(commonKey(s.id), s.options), custom: store.custom(commonKey(s.id), s.options) }]));
  /** @param {string} id */
  const sectionOf = (id) => {
    const sec = common.find((s) => s.id === id);
    if (!sec) throw new Error(`없는 공통 설정: ${id}`);
    return sec;
  };
  /** 공통 설정이 바뀌었다고 알린다 @param {string[]} ids */
  function commonChanged(ids) {
    for (const id of ids) {
      for (const fn of [...(commonListeners.get(id) ?? [])]) {
        try {
          fn();
        } catch (e) {
          console.error(`[${info.name}]`, e);
        }
      }
    }
  }

  /**
   * 명령어 설정을 바꾸고, 켜짐이 바뀌었으면 onEnabled로 알린다
   * @template T @param {CommandReg} r @param {() => T} change @returns {T}
   */
  function changeCommand(r, change) {
    const was = enabledOf(r.def);
    const v = change();
    const now = enabledOf(r.def);
    if (now !== was) {
      for (const fn of [...r.listeners]) {
        try {
          fn(now);
        } catch (e) {
          console.error(`[${info.name}]`, e);
        }
      }
    }
    return v;
  }

  /** 제공한 서비스를 호출한 것 (호스트의 call 번호 → 정리 신호) @type {Map<number, AbortController>} */
  const serving = new Map();

  /** @param {string} k */
  function announce(k) {
    const r = regs.get(k);
    if (!r || !hostId) return;
    if (r.kind === 'command') post({ t: 'command', k, def: commandData(r.def), state: commandState(r.def) });
    else if (r.kind === 'transform') {
      // 옛 아카커맨드: 입력 변환을 모른다
      if (supports(TRANSFORM_SERVICE)) post({ t: 'transform', k, def: { places: r.def.places, triggers: r.def.triggers, deletes: r.def.deletes === true } });
      else warnMissing(TRANSFORM_SERVICE);
    } else if (!supports(LIBRARY_SERVICE)) {
      // 옛 아카커맨드: 라이브러리를 모른다
      if (r.kind === 'use') setUseState(r, { status: 'unsupported' });
      else warnMissing(LIBRARY_SERVICE);
    } else if (r.kind === 'provide') {
      post({ t: 'provide', k, name: r.def.name, version: versionText(r.def.version), description: r.def.description });
    } else {
      post({ t: 'use', k, name: r.name, version: r.version == null ? undefined : versionText(r.version) });
    }
  }

  /** @param {UseReg} r @param {UseReg['state']} state */
  function setUseState(r, state) {
    if (JSON.stringify(r.state) === JSON.stringify(state)) return;
    r.state = state;
    for (const fn of [...r.listeners]) {
      try {
        fn();
      } catch (e) {
        console.error(`[${info.name}]`, e);
      }
    }
  }

  function disconnect() {
    hostId = null;
    setStatus('waiting');
    for (const p of pending.values()) p.reject(new Error('아카커맨드가 정리되었습니다'));
    pending.clear();
    for (const ac of serving.values()) ac.abort(new Error('아카커맨드가 정리되었습니다'));
    serving.clear();
    for (const r of regs.values()) if (r.kind === 'use') setUseState(r, { status: 'waiting' });
  }

  /** 아카커맨드가 모르는 기능을 처음 한 번 알리고 오류 글자를 돌려준다 @param {string} m */
  function warnMissing(m) {
    const text = `아카커맨드를 업데이트해야 쓸 수 있는 기능입니다 (${m})`;
    if (!warnedMissing.has(m)) {
      warnedMissing.add(m);
      console.error(`[${info.name}] ${text}`);
      if (m !== 'toast') fire('toast', { text: `${info.name}: ${text}`, ms: 5000 });
    }
    return text;
  }

  /** 이 스크립트를 호환 층에 알린다 @param {{ ask?: boolean, to?: string }} [opts] */
  const announceSelf = (opts = {}) => sendAnnounce({ role: 'client', id: me, name: info.name, version: String(info.version ?? ''), p: PROTOCOL, client: CLIENT_VERSION, ...opts });

  /** 호환 층: 아카커맨드가 누구이고 프로토콜 버전이 맞는지 받는다 (gate가 열린 뒤) */
  const startCompat = () => listenAnnounce((a) => {
    if (a.role !== 'host' || (a.to && a.to !== me)) return;
    if (a.ask) announceSelf({ to: a.id });
    if (a.p !== PROTOCOL) {
      // 프로토콜이 다르면 데이터 층의 메시지 모양을 믿을 수 없어 연결하지 않는다. 호스트도 이 announce로 안내한다
      if (mismatch?.host !== a.p) console.error(`[${info.name}] 아카커맨드 프로토콜 버전이 맞지 않습니다 (${a.name} ${a.version}: ${a.p}, 이 스크립트 ${PROTOCOL})`);
      mismatch = { host: a.p, client: PROTOCOL, name: a.name, version: a.version };
      if (!hostId) setStatus('mismatch');
      return;
    }
    if (a.id === helloTo) return;
    helloTo = a.id;
    hello();
  }, ac.signal);

  /** 아카커맨드의 메시지를 받기 시작한다 (gate가 열린 뒤) */
  const startListening = () => listen(
    TO_CLIENT,
    (msg) => {
      if (msg.to && msg.to !== me) return;
      switch (msg.t) {
        case 'ready': {
          // 호환 층에서 버전이 같다고 알아본 호스트만 받는다
          if (!msg.to || msg.h !== helloTo) return;
          host = msg.info;
          if (msg.h === hostId) return;
          if (hostId) disconnect();
          hostId = msg.h;
          for (const k of regs.keys()) announce(k);
          mismatch = null;
          setStatus('ready');
          resolveReady(/** @type {HostInfo} */ (host));
          return;
        }
        case 'theme':
          if (host && msg.h === hostId) host = { ...host, dark: !!msg.dark };
          return;
        case 'bye':
          if (msg.h === helloTo) helloTo = null;
          if (msg.h === hostId) disconnect();
          return;
        case 'call':
          if (msg.h === hostId) answer(msg);
          return;
        case 'cancel':
          if (msg.h === hostId) serving.get(msg.n)?.abort(new Error('호출한 쪽이 취소했습니다'));
          return;
        case 'service': {
          const r = regs.get(String(msg.k));
          if (msg.h !== hostId || r?.kind !== 'use') return;
          setUseState(r, serviceState(msg.state));
          return;
        }
        case 'unprovided': {
          const r = regs.get(String(msg.k));
          if (msg.h === hostId && r?.kind === 'provide') console.error(`[${info.name}] 라이브러리를 제공하지 못했습니다 (${r.def.name}): ${msg.e}`);
          return;
        }
        case 'reply': {
          const p = pending.get(msg.n);
          if (!p) return;
          pending.delete(msg.n);
          if (msg.ok) p.resolve(msg.v);
          else p.reject(new Error(msg.e));
          return;
        }
        case 'progress':
          pending.get(msg.n)?.onProgress?.(msg.v);
          return;
        default:
      }
    },
    ac.signal,
  );

  /** 호스트가 호출한 콜백에 답한다. 동기로 끝나면 동기로 답한다 */
  function answer({ n, m, k, a }) {
    const reply = (ok, v) => {
      serving.delete(n);
      post(ok ? { t: 'reply', n, ok, v } : { t: 'reply', n, ok, e: errorText(v) });
    };
    let result;
    try {
      const r = regs.get(k);
      if (typeof m === 'string' && (m.startsWith('common.') || m === 'script.reset')) result = scriptCall(m, a);
      else if (r?.kind === 'provide' && m === 'provide') result = serve(r.def, n, a);
      else if (r?.kind === 'transform' && m === 'transform') result = r.def.transform(transformContext(a));
      else result = callback(r, m, a);
    } catch (e) {
      reply(false, e);
      return;
    }
    if (result && typeof result.then === 'function') result.then((v) => reply(true, v), (e) => reply(false, e));
    else reply(true, result);
  }

  /** 제공한 서비스의 함수를 호출한다 @param {ServiceDef} def @param {number} n @param {any} a */
  function serve(def, n, a) {
    const method = String(a?.method);
    const fn = Object.hasOwn(def.methods, method) ? def.methods[method] : null;
    if (typeof fn !== 'function') throw new Error(`없는 함수: ${def.name}.${method}`);
    const ac = new AbortController();
    serving.set(n, ac);
    const from = { id: String(a?.from?.id ?? ''), name: String(a?.from?.name ?? '') };
    return fn.apply({ signal: ac.signal, from }, Array.isArray(a?.args) ? a.args : []);
  }

  /** @returns {any} */
  function callback(r, m, a) {
    if (!r || r.kind !== 'command') throw new Error('없는 등록');
    const d = r.def;
    // 세부 설정 값은 부를 때마다 읽어 넘긴다
    const options = () => store.values(d.name, d.options);
    if (m === 'suggest') return d.suggest?.({ ...a, options: options() });
    if (m === 'enter') return typeof d.enter === 'function' ? d.enter(fieldContext(a, options())) : undefined;
    if (m === 'pick') return d.pick?.(a.choice, fieldContext(a.ctx, options()));
    if (m === 'run') return d.run?.({ ...a, options: options() });
    if (m === 'picture') return d.picture?.(a).then((blob) => (blob ? toWire(blob) : null));
    // 설정 화면: 값을 바꾸고 새 값을 돌려준다
    const withState = (v) => Promise.resolve(v).then((x) => ({ value: x ?? undefined, state: commandState(d) }));
    if (m === 'setting.enable') return withState(changeCommand(r, () => store.setEnabled(d.name, d.defaultEnabled !== false, !!a?.enabled)));
    if (m === 'setting.option') return withState(store.setOption(d.name, d.options, String(a?.key), a?.value));
    if (m === 'setting.reset') return withState(changeCommand(r, () => store.reset(d.name)));
    if (m === 'setting.action') {
      const action = d.actions?.find((x) => x.key === a?.key);
      if (!action) throw new Error(`없는 동작: ${d.name}/${a?.key}`);
      return withState(action.run());
    }
    throw new Error(`없는 콜백: ${m}`);
  }

  /** 설정 화면이 부른 공통 설정·스크립트 전체 호출. 새 값을 돌려준다 @returns {any} */
  function scriptCall(m, a) {
    const withState = (v, ids) =>
      Promise.resolve(v).then((x) => {
        commonChanged(ids);
        return { value: x ?? undefined, state: commonState() };
      });
    if (m === 'script.reset') {
      for (const r of regs.values()) if (r.kind === 'command') changeCommand(r, () => store.reset(r.def.name));
      for (const s of common) store.reset(commonKey(s.id));
      const commands = Object.fromEntries([...regs].filter(([, r]) => r.kind === 'command').map(([k, r]) => [k, commandState(/** @type {any} */ (r).def)]));
      commonChanged(common.map((s) => s.id));
      return { commands, common: commonState() };
    }
    if (m === 'common.reset') {
      const ids = a?.section == null ? common.map((s) => s.id) : [sectionOf(String(a.section)).id];
      for (const id of ids) store.reset(commonKey(id));
      return withState(undefined, ids);
    }
    const sec = sectionOf(String(a?.section));
    if (m === 'common.option') {
      store.setOption(commonKey(sec.id), sec.options, String(a?.key), a?.value);
      return withState(undefined, [sec.id]);
    }
    if (m === 'common.action') {
      const action = sec.actions?.find((x) => x.key === a?.key);
      if (!action) throw new Error(`없는 동작: ${sec.id}/${a?.key}`);
      return withState(action.run(), []);
    }
    throw new Error(`없는 콜백: ${m}`);
  }

  /**
   * 호스트 서비스를 호출한다
   * @param {string} m @param {unknown} [a]
   * @param {{ signal?: AbortSignal, onProgress?: (v: any) => void }} [opts]
   */
  async function call(m, a, { signal, onProgress } = {}) {
    await ready;
    if (!hostId) throw new Error('아카커맨드가 없습니다');
    if (!supports(m)) throw new Error(warnMissing(m));
    signal?.throwIfAborted();
    const n = ++nextCall;
    return new Promise((resolve, reject) => {
      const stop = () => {
        pending.delete(n);
        post({ t: 'cancel', n });
        reject(signal?.reason ?? new Error('취소됨'));
      };
      signal?.addEventListener('abort', stop, { once: true });
      const done = (fn) => (v) => {
        signal?.removeEventListener('abort', stop);
        fn(v);
      };
      pending.set(n, { resolve: done(resolve), reject: done(reject), onProgress });
      post({ t: 'call', n, m, a });
    });
  }

  /** 호스트가 그 기능을 가졌는지. 옛 아카커맨드(services를 알리지 않음)면 모두 있는 것으로 본다 @param {string} m */
  function supports(m) {
    return !host?.services || host.services.includes(m);
  }

  /** 호스트가 없어도 되는 단방향 메시지 (없거나 그 기능을 모르면 버린다) @param {string} m @param {unknown} [a] */
  function fire(m, a) {
    if (hostId && supports(m)) call(m, a).catch(() => {});
  }

  /**
   * 서비스를 호출한다. 아직 없으면(wait) 생길 때까지 기다리고, 시간이 넘으면 거절한다
   * @param {UseReg} r @param {string} method @param {unknown[]} args @param {CallOptions} [opts]
   * @returns {Promise<any>}
   */
  function invoke(r, method, args, { timeout = 10000, signal, wait = true } = {}) {
    if (signal?.aborted) return Promise.reject(signal.reason ?? new Error('취소됨'));
    return new Promise((resolve, reject) => {
      let n = 0;
      let done = false;
      let timer = 0;
      const finish = () => {
        if (done) return false;
        done = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        r.listeners.delete(tryNow);
        if (n) pending.delete(n);
        return true;
      };
      /** @param {unknown} e */
      const fail = (e) => {
        // 제공 쪽에 이미 보냈으면 거둔다 (호스트가 제공 쪽의 signal을 abort한다)
        if (n && pending.has(n) && hostId) post({ t: 'cancel', n });
        if (finish()) reject(e);
      };
      const onAbort = () => fail(signal?.reason ?? new Error('취소됨'));
      function tryNow() {
        if (done || n) return;
        const st = r.state.status;
        if (st === 'ready' && hostId) {
          n = ++nextCall;
          pending.set(n, { resolve: (v) => finish() && resolve(v), reject: (e) => finish() && reject(e) });
          post({ t: 'invoke', n, name: r.name, method, a: args });
        } else if (st === 'version' || st === 'unsupported' || !wait) {
          fail(new Error(stateText(r)));
        }
      }
      signal?.addEventListener('abort', onAbort, { once: true });
      if (timeout > 0) {
        timer = setTimeout(() => {
          const why = n ? '응답이 없습니다' : stateText(r);
          fail(new Error(`시간 초과 (${timeout}ms): ${r.name}.${method}: ${why}`));
        }, timeout);
      }
      r.listeners.add(tryNow);
      tryNow();
    });
  }

  /** 서비스를 쓸 수 없는 까닭 (오류 글자) @param {UseReg} r */
  function stateText(r) {
    const s = r.state;
    if (s.status === 'unsupported') return `아카커맨드를 업데이트해야 쓸 수 있는 기능입니다 (${LIBRARY_SERVICE})`;
    if (s.status === 'version') return `${r.name}의 버전이 맞지 않습니다 (필요 ${versionText(r.version)} 이상, 지금 ${s.version ?? '?'})`;
    if (s.status === 'missing') return `${r.name}을(를) 제공하는 스크립트가 없습니다`;
    if (s.status === 'waiting') return hostId ? `${r.name}을(를) 확인하는 중입니다` : '아카커맨드가 없습니다';
    return '';
  }

  /**
   * 키로 등록하고 signal이 abort되면 뺀다
   * @param {any} reg @param {AbortSignal} signal @param {string} removeType
   */
  function register(reg, signal, removeType) {
    const k = String(++nextKey);
    if (signal.aborted) return k;
    regs.set(k, reg);
    announce(k);
    // 옛 아카커맨드는 unprovide·unuse를 모르지만 모르는 메시지는 버린다
    signal.addEventListener(
      'abort',
      () => {
        regs.delete(k);
        if (hostId) post({ t: removeType, k });
      },
      { once: true },
    );
    return k;
  }

  // 아카커맨드가 먼저 떠 있으면 announce로 답한다. 없으면 뜰 때 announce를 보낸다. 버전이 같으면 hello → ready로 이어진다
  Promise.resolve(gate).then((open) => {
    if (!open || ac.signal.aborted) return;
    started = true;
    startListening();
    startCompat();
    announceSelf({ ask: true });
  });

  return {
    /** 아카커맨드와 처음 이어지면 끝난다 */
    ready,
    /** 이 스크립트 (createClient에 준 것) */
    info,
    /** 아카커맨드와 이어진 상태 (waiting·ready·mismatch) */
    get status() {
      return status;
    },
    /** 프로토콜 버전이 달라 연결하지 않았을 때 두 버전과 그 아카커맨드(name·version), 아니면 null */
    get mismatch() {
      return mismatch;
    },
    /**
     * 같은 프로토콜의 아카커맨드에 hello를 보냈는데 아직 ready를 받지 못했는지.
     * waiting인데 이것이 참이면 아카커맨드는 있지만 이어지지 못한 것이다 (안내 배너가 아카커맨드 없음과 나눠 알린다)
     */
    get connecting() {
      return status === 'waiting' && helloTo !== null;
    },
    /**
     * 아카커맨드를 다시 찾는다 (안내 배너의 [다시 연결]). 이어져 있으면 아무것도 하지 않는다.
     * 앞서 hello를 보낸 아카커맨드라도 announce에 다시 답하면 hello부터 다시 한다 (ready를 놓쳤을 때)
     */
    reconnect() {
      if (!started || ac.signal.aborted || hostId) return;
      helloTo = null;
      announceSelf({ ask: true });
    },
    /**
     * 이어진 상태가 바뀌면 호출한다 (Tampermonkey 메뉴 바꾸기 등)
     * @param {(s: Status) => void} fn @param {AbortSignal} [signal] abort되면 뗀다
     */
    onStatus(fn, signal) {
      statusListeners.add(fn);
      signal?.addEventListener('abort', () => statusListeners.delete(fn), { once: true });
    },
    /** 이어진 아카커맨드가 그 기능(toast·upload·insertHtml·saveUndo 등)을 가졌는지 @param {string} name */
    supports: (name) => !!hostId && supports(name),
    /** 지금 페이지 (ready 뒤에) */
    get page() {
      return host?.page ?? { type: PAGE.OTHER, channel: null, articleId: null };
    },
    /** 사이트가 어두운 테마인지. 화면을 열 때 호스트의 data-theme을 이것으로 정한다 */
    isDark: () => !!host?.dark,
    /**
     * 페이지에 붙이는 섀도 호스트에 달 속성 이름. 달아 두면 열려 있는 동안 사이트 테마가 바뀔 때
     * 아카커맨드가 data-theme을 바꿔 준다
     */
    get hostAttribute() {
      return host?.hostAttribute ?? 'data-arca-command';
    },

    /**
     * 명령어를 등록한다
     * @param {CommandDef} def @param {AbortSignal} signal abort되면 뺀다
     * @returns {{ refresh: () => void, readonly enabled: boolean, onEnabled: (fn: (enabled: boolean) => void, signal?: AbortSignal) => void }}
     *   refresh: suggest가 쓰는 데이터가 바뀌었을 때 열린 목록을 다시 맞춘다.
     *   enabled: 설정 화면의 '사용'이 켜져 있는지 (등록 직후부터 읽힌다). 명령어로 켜 두는 기능은 처음 되살리기 전에 이것을 본다.
     *   onEnabled: 설정 화면에서 켜짐이 바뀌면(기본값으로 포함) 새 값으로 호출한다. 꺼지면 명령어로 켠 기능도 끈다
     *   (다른 탭에서 바꾼 것은 모른다)
     */
    registerCommand(def, signal) {
      // 설정 값을 이름으로 저장하므로 같은 이름을 둘 받지 않는다
      if ([...regs.values()].some((r) => r.kind === 'command' && r.def.name === def.name)) throw new Error(`같은 이름의 명령어를 이미 등록했습니다: ${def.name}`);
      /** @type {CommandReg} */
      const r = { kind: 'command', def, listeners: new Set() };
      const k = register(r, signal, 'uncommand');
      signal.addEventListener('abort', () => r.listeners.clear(), { once: true });
      return {
        refresh() {
          if (!signal.aborted && hostId) post({ t: 'refresh', k });
        },
        get enabled() {
          return enabledOf(def);
        },
        onEnabled(fn, sig) {
          if (signal.aborted || sig?.aborted) return;
          r.listeners.add(fn);
          sig?.addEventListener('abort', () => r.listeners.delete(fn), { once: true });
        },
      };
    },

    /**
     * 입력 변환을 등록한다 (마크다운 입력 모드처럼 친 글자를 그 자리에서 바꾸는 기능). 모드를 켤 때 등록하고 끌 때 signal을 abort한다.
     * 키·한글 조합·명령어 목록과의 겹침·글자 바꾸기는 아카커맨드가 맡는다. 옛 아카커맨드(입력 변환을 모름)면 처음 한 번 알리고 등록하지 않는다
     * @param {TransformDef} def @param {AbortSignal} signal abort되면 뺀다
     */
    registerTransform(def, signal) {
      if (typeof def?.transform !== 'function') throw new Error('입력 변환에 transform이 없습니다');
      if (!Array.isArray(def.places) || !def.places.length) throw new Error('입력 변환에 places가 없습니다');
      if (def.triggers?.some((x) => typeof x !== 'string' || x.length !== 1)) throw new Error('triggers는 한 글자씩입니다');
      register({ kind: 'transform', def }, signal, 'untransform');
    },

    /** 설정 화면을 이 스크립트로 연다 (명령어·공통 설정이 없으면 라이브러리 보기, 그것도 없으면 보던 곳) */
    openSettings() {
      if (hostId) post({ t: 'openSettings', id: info.id });
    },

    /**
     * 공통 설정 섹션의 값을 읽는다
     * @param {string} id createClient의 common에 넘긴 섹션 id
     * @returns {{ get: () => Record<string, any>, onChange: (fn: () => void, signal?: AbortSignal) => void }}
     *   get: 지금 값 (바꾸지 않았으면 기본값). onChange: 설정 화면에서 바꾸면 호출한다 (다른 탭에서 바꾼 것은 모른다)
     */
    common(id) {
      const sec = sectionOf(id);
      return {
        get: () => store.values(commonKey(sec.id), sec.options),
        onChange(fn, signal) {
          if (signal?.aborted) return;
          const set = commonListeners.get(sec.id) ?? new Set();
          commonListeners.set(sec.id, set);
          set.add(fn);
          signal?.addEventListener('abort', () => set.delete(fn), { once: true });
        },
      };
    },

    /**
     * 다른 스크립트가 호출할 수 있는 서비스(라이브러리)를 제공한다. 같은 이름은 먼저 등록한 스크립트의 것이 된다.
     * 아카커맨드가 다시 떠도 다시 보낸다. 옛 아카커맨드(라이브러리를 모름)면 처음 한 번 알리고 제공하지 않는다
     * @param {ServiceDef} def @param {AbortSignal} signal abort되면 거두고, 쓰던 쪽에는 사라졌다고 알린다
     */
    provide(def, signal) {
      if (serviceScript(def.name) !== info.id) throw new Error(`서비스 이름은 '${info.id}/<서비스>'여야 합니다: ${def.name}`);
      if (!parseVersion(def.version)) throw new Error(`서비스 버전이 틀렸습니다: ${def.name} ${def.version}`);
      if (!def.methods || typeof def.methods !== 'object') throw new Error(`서비스에 methods가 없습니다: ${def.name}`);
      register({ kind: 'provide', def }, signal, 'unprovide');
    },

    /**
     * 다른 스크립트가 제공하는 서비스를 쓴다. 제공하는 스크립트가 늦게 떠도, 다시 떠도 따라간다
     * @param {string} name `<스크립트 id>/<서비스>`
     * @param {{ version?: string | number, signal?: AbortSignal }} [opts]
     *   version: 필요한 버전 (없으면 info.requires에 적은 버전). signal: abort되면 그만 받아 본다
     */
    use(name, { version, signal } = {}) {
      if (!serviceScript(name)) throw new Error(`서비스 이름이 틀렸습니다: ${name}`);
      const want = version ?? info.requires?.find((x) => x.service === name)?.version;
      /** @type {UseReg} */
      const r = { kind: 'use', name, version: want, state: { status: 'waiting' }, listeners: new Set() };
      const ac = new AbortController();
      signal?.addEventListener('abort', () => ac.abort(), { once: true });
      register(r, ac.signal, 'unuse');
      return {
        name,
        /** 상태 (waiting·ready·missing·version·unsupported) */
        get status() {
          return r.state.status;
        },
        /** 지금 호출할 수 있는지 */
        get available() {
          return r.state.status === 'ready' && !!hostId;
        },
        /** 제공하는 스크립트가 가진 버전 (없으면 undefined) */
        get version() {
          return r.state.version;
        },
        /** 제공하는 스크립트 { id, name, version } */
        get provider() {
          return r.state.provider;
        },
        /** 쓸 수 없는 까닭 (쓸 수 있으면 빈 글자) */
        get reason() {
          return stateText(r);
        },
        /** 상태가 바뀌면 호출한다 @param {(status: ServiceStatus) => void} fn @param {AbortSignal} [sig] abort되면 뗀다 */
        onChange(fn, sig) {
          const f = () => fn(r.state.status);
          r.listeners.add(f);
          sig?.addEventListener('abort', () => r.listeners.delete(f), { once: true });
        },
        /** 쓸 수 있게 되면 끝난다 (시간 제한 없음) @param {AbortSignal} [sig] @returns {Promise<void>} */
        whenReady(sig) {
          return new Promise((resolve, reject) => {
            const check = () => {
              if (r.state.status !== 'ready') return;
              r.listeners.delete(check);
              resolve();
            };
            sig?.addEventListener(
              'abort',
              () => {
                r.listeners.delete(check);
                reject(sig.reason);
              },
              { once: true },
            );
            r.listeners.add(check);
            check();
          });
        },
        /** 함수를 호출한다 (아직 없으면 기다리고, 10초가 넘으면 거절) @param {string} method @param {...unknown} args */
        call: (method, ...args) => invoke(r, method, args),
        /** 옵션을 주고 호출한다 @param {string} method @param {unknown[]} args @param {CallOptions} [opts] */
        callWith: (method, args, opts) => invoke(r, method, args, opts),
        /** 그만 받아 본다 */
        close: () => ac.abort(),
      };
    },

    /**
     * 화면 아래 토스트 @param {string} text @param {number} [ms] 보일 시간 (0이면 다음 토스트까지)
     */
    toast: (text, ms) => fire('toast', { text, ms }),
    removeToast: () => fire('removeToast'),

    /**
     * 글쓰기 에디터 설정대로 이미지를 올린다. 장마다 서버 응답({ link, … })을 files 순서대로 돌려준다
     * @param {Blob[]} files
     * @param {{ signal?: AbortSignal, onProgress?: (done: number) => void }} [opts]
     * @returns {Promise<Record<string, string>[]>}
     */
    async upload(files, opts) {
      const wire = await Promise.all(files.map(toWire));
      return call('upload', { files: wire }, opts);
    },

    /** 글쓰기 본문의 지금 커서(선택 영역) 자리에 HTML을 넣는다 (실행 취소 단계도 남긴다) @param {string} html */
    insertHtml: (html) => call('insertHtml', { html }),
    /** 글쓰기 본문에 실행 취소 단계를 남긴다 (본문 DOM을 직접 고치기 전후에) */
    saveUndo: () => fire('saveUndo'),

    /** 이 클라이언트를 정리한다 (등록한 것도 모두 뺀다) */
    close() {
      if (hostId) post({ t: 'bye' });
      disconnect();
      regs.clear();
      statusListeners.clear();
      ac.abort();
    },
  };
}

/**
 * 호스트가 보낸 서비스 상태의 모양을 확인한다 (페이지 스크립트도 같은 이벤트를 보낼 수 있다)
 * @param {any} s @returns {{ status: 'ready' | 'missing' | 'version', version?: string, provider?: { id: string, name: string, version: string } }}
 */
function serviceState(s) {
  const status = ['ready', 'missing', 'version'].includes(s?.status) ? s.status : 'missing';
  const p = s?.provider;
  return {
    status,
    version: typeof s?.version === 'string' ? s.version : undefined,
    provider: p && typeof p === 'object' ? { id: String(p.id ?? ''), name: String(p.name ?? ''), version: String(p.version ?? '') } : undefined,
  };
}

/** 정의에서 함수를 뺀다 @param {CommandDef} d */
function commandData(d) {
  return {
    name: d.name,
    aliases: d.aliases,
    places: d.places,
    description: d.description,
    title: d.title,
    paletteDescription: d.paletteDescription,
    glyph: d.glyph,
    usage: d.usage,
    args: d.args,
    flags: d.flags,
    optionalArgs: d.optionalArgs,
    noArgs: d.noArgs,
    list: d.list,
    suggest: !!d.suggest,
    enter: typeof d.enter === 'function' ? 'call' : d.enter,
    pick: !!d.pick,
    run: !!d.run,
    picture: !!d.picture,
    options: d.options,
    actions: d.actions?.map(actionData),
  };
}

/** 동작 버튼에서 함수를 뺀다 @param {ActionDef} a */
const actionData = ({ key, label, description, busyText }) => ({ key, label, description, busyText });

/** 공통 설정 섹션에서 함수를 뺀다 @param {CommonSection} s */
const sectionData = (s) => ({ id: s.id, title: s.title, description: s.description, options: s.options, actions: s.actions?.map(actionData) });

/**
 * 호스트가 준 입력 변환 문맥의 모양을 맞춘다 (페이지 스크립트도 같은 이벤트를 보낼 수 있다)
 * @param {any} a @returns {TransformContext}
 */
function transformContext(a) {
  const block = typeof a?.block === 'string' && /^[a-z][a-z0-9]{0,15}$/.test(a.block) ? a.block : null;
  const inputType = a?.inputType === 'delete' ? 'delete' : 'insert';
  return {
    before: String(a?.before ?? ''),
    lineStart: !!a?.lineStart,
    lineEnd: !!a?.lineEnd,
    rich: !!a?.rich,
    data: String(a?.data ?? ''),
    block,
    inputType,
    inline: inputType === 'delete' ? inlineInfo(a?.inline) : null,
  };
}

/** 지우기 문맥의 서식 요소 모양을 맞춘다 (모양이 틀리면 null) @param {any} x @returns {InlineInfo | null} */
function inlineInfo(x) {
  if (!x || typeof x !== 'object' || !['strong', 'em', 's', 'a'].includes(x.tag) || typeof x.text !== 'string') return null;
  /** @type {InlineInfo} */
  const info = { tag: x.tag, text: x.text };
  if (x.tag === 'a') info.href = typeof x.href === 'string' ? x.href : '';
  return info;
}

/**
 * 호스트가 준 입력 필드 문맥에 명령어 글자의 자리를 찾는 함수와 세부 설정 값을 붙인다
 * @param {{ name: string, args: string, flags: Record<string, true | string>, rich: boolean, ctrl: boolean, text: string }} a
 * @param {Record<string, any>} options
 * @returns {FieldContext}
 */
function fieldContext(a, options) {
  return { ...a, options, target: () => findTarget(a.text) };
}

/** 지금 커서 바로 앞이 text인 자리 @param {string} text @returns {CommandTarget | null} */
function findTarget(text) {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  if (active instanceof HTMLTextAreaElement) {
    const ta = active;
    const end = ta.selectionEnd;
    const start = end - text.length;
    if (ta.selectionStart !== end || start < 0 || ta.value.slice(start, end) !== text) return null;
    const intact = () => ta.isConnected && ta.value.slice(start, end) === text;
    return {
      field: ta,
      node: ta,
      start,
      end,
      intact,
      remove() {
        if (!intact()) return false;
        ta.focus();
        ta.setSelectionRange(start, end);
        if (!document.execCommand('insertText', false, '')) {
          ta.setRangeText('', start, end, 'end');
          ta.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
        }
        return true;
      },
      caretToEnd() {
        ta.focus();
        if (intact()) ta.setSelectionRange(end, end);
      },
    };
  }
  const sel = getSelection();
  const node = sel?.focusNode;
  if (!sel || !sel.isCollapsed || !node || node.nodeType !== Node.TEXT_NODE) return null;
  const textNode = /** @type {Text} */ (node);
  const field = /** @type {HTMLElement | null} */ (textNode.parentElement?.closest('[contenteditable="true"]'));
  const end = sel.focusOffset;
  const start = end - text.length;
  if (!field || start < 0 || textNode.data.slice(start, end) !== text) return null;
  const intact = () => textNode.isConnected && end <= textNode.length && textNode.data.slice(start, end) === text;
  /** @param {number} from @param {number} to */
  const select = (from, to) => {
    const r = document.createRange();
    r.setStart(textNode, from);
    r.setEnd(textNode, to);
    const s = getSelection();
    s?.removeAllRanges();
    s?.addRange(r);
    return r;
  };
  return {
    field,
    node: textNode,
    start,
    end,
    intact,
    remove() {
      if (!intact()) return false;
      field.focus();
      const r = select(start, end);
      if (!document.execCommand('insertText', false, '')) {
        r.deleteContents();
        field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
      }
      return true;
    },
    caretToEnd() {
      field.focus();
      if (intact()) select(end, end);
    },
  };
}
