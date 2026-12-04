/**
 * 명령어 레지스트리. 명령어 하나를 registerCommand로 한 번 등록하면, places에 적은 곳에서 쓸 수 있다.
 *
 * - 입력 필드(body: rich 칸, comment: plain 칸): `/`를 친 자리에서 바로 동작한다. 키 입력·`/` 검사·옵션 바·후보 목록·그리드는
 *   엔진(field/index.js)이 맡고, 명령어는 무엇을 보일지(suggest)·Enter로 무엇을 할지(enter)·고르면 무엇을 할지(pick)만 정한다.
 * - 명령어 팔레트(palette): 입력 필드가 아닌 곳에서 `/`를 누르면 뜨는 팔레트에서 고른 뒤 run을 호출한다.
 *
 * signal이 abort되면(스크립트 정리·HMR) 빠진다. 설정에서 끈 명령어는 등록한 채로 두고 목록에서만 뺀다(enabled).
 *
 * 다른 스크립트의 명령어는 bridge.js가 이 스펙의 프록시 정의로 바꿔 등록한다(콜백은 메시지로 호출한다).
 * 그래서 suggest·enter·pick이 돌려주는 값과 후보는 함수·DOM이 아닌 JSON으로 옮길 수 있는 값으로 두고, suggest는 Promise여도 된다.
 * ctx의 spot·write·remove 등은 엔진 안의 명령어(`/settings`)만 쓴다. 다른 스크립트에는 메시지로 보낼 수 있는 것만 간다.
 */

/**
 * @typedef {'body' | 'comment' | 'palette'} Place
 *   body: HTML을 넣을 수 있는 입력 필드(startCommands의 richFields), comment: 글자만 넣는 입력 필드(plainFields), palette: 명령어 팔레트
 *
 * @typedef {object} CommandDef
 * @property {string} name          `/` 뒤에 치는 이름 (영문 소문자). 예: 'e'
 * @property {string[]} [aliases]   같은 명령어로 볼 다른 이름 (예: '트위터')
 * @property {Place[]} places       쓸 수 있는 곳
 * @property {string} description   목록에 보일 짧은 설명
 * @property {string} [paletteDescription] 명령어 팔레트 목록에만 다르게 보일 설명 (없으면 description)
 * @property {string} [glyph]       입력 필드 명령어 목록의 이름 앞에 보일 이모지
 * @property {string} [usage]       입력 필드에서 이름을 끝까지 쳤을 때 상태 표시줄에 보일 사용법 (예: 'Enter 그리드 피커').
 *   받는 것은 args에서 앞에 붙여 보인다 (command-line.js의 usageText). 명령어 팔레트에서는 보이지 않는다
 * @property {import('./command-line.js').ArgSpec} [args]  받는 인자. 옵션 바 아래 줄에 `검색어 [이름 | 기수 | 별명]`처럼 보인다
 * @property {import('./command-line.js').FlagSpec[]} [flags]  이름 바로 뒤에 쓸 수 있는 플래그 (문법은 command-line.js)
 * @property {boolean} [optionalArgs] 입력 필드에서 인자 없이 `/<이름>`만으로도 동작하는지 (Enter 그리드 피커 등).
 *   명령어 목록에서 고르면 공백 없이 이름만 채운다
 * @property {boolean} [noArgs]     인자 없이 이름 뒤 Enter로만 실행하는지. 명령어 목록에서 고르면 바로 enter를 호출한다
 * @property {ListOptions} [list]   입력 필드 후보 목록·그리드의 글자
 * @property {(ctx: SuggestContext) => SuggestResult | Promise<SuggestResult>} [suggest]
 *   인자 후보. 입력 필드에서는 인자를 치는 동안(토큰 하나, 뒤 공백 없이), 그리드에서는 검색어마다, 명령어 팔레트에서는 이름 뒤 공백부터 호출한다
 * @property {'list' | 'grid' | ((ctx: FieldContext) => Result)} [enter]
 *   입력 필드에서 인자 없이 Enter를 쳤을 때. 'list': 인자 없는 suggest 결과를 목록으로, 'grid': 검색창과 그리드, 함수: 그 결과대로
 * @property {(choice: Candidate, ctx: FieldContext) => Result} [pick]  입력 필드에서 후보를 골랐을 때
 * @property {(ctx: { args: string, flags: Record<string, true | string>, choice?: Candidate }) => void | Promise<void>} [run]
 *   명령어 팔레트에서 실행했을 때 (팔레트를 닫은 뒤 호출한다). suggest가 있으면 choice는 고른 후보
 * @property {(key: string) => Promise<Blob | null>} [picture]  후보의 picture 글자로 이미지를 준다 (예: 멤버 프로필 사진 JPEG)
 * @property {() => boolean} [enabled]  켜져 있는지 (없으면 늘 켜짐). 꺼지면 목록·팔레트·입력 필드에서 뺀다. 바뀌면 refresh()를 부른다
 *
 * @typedef {object} ListOptions
 * @property {string} [title]       목록·그리드의 이름 (접근성)
 * @property {string} [placeholder] 그리드 검색창 안내
 * @property {string} [empty]       후보가 없을 때 상태 표시줄
 * @property {string} [verb]        상태 표시줄의 Enter 설명 (기본 '넣기'. 예: '쓰기', '실행')
 * @property {string} [ctrlEnter]   Ctrl+Enter로 목록을 둔 채 고를 수 있으면 그 설명 (예: '트위터 열기'). pick의 ctx.ctrl이 참이다
 *
 * @typedef {object} SuggestContext
 * @property {string} args          플래그 뒤의 인자 (그리드에서는 검색어)
 * @property {Record<string, true | string>} flags
 * @property {'list' | 'grid' | 'palette'} view  어디에 보일 후보인지
 *
 * 후보 목록 / 묶은 후보(그리드에서 검색어가 없을 때) / 후보 대신 보일 안내
 * @typedef {Candidate[] | { groups: CandidateGroup[] } | { hint: string }} SuggestResult
 *
 * @typedef {object} Candidate
 * @property {string} label         목록에 보일 이름
 * @property {string} [title]       전체 이름 (접근성·그리드 상태 표시줄. 없으면 label)
 * @property {string} [detail]      이름 오른쪽에 흐리게 보일 설명
 * @property {string} [chip]        이름 뒤에 붙일 맞은 별명 등
 * @property {[number, number] | null} [hit]  강조할 맞은 글자 [시작, 길이] (chip이 있으면 chip 안, 없으면 label 안)
 * @property {string} [glyph]       이름 앞에 그릴 이모지 (여럿이면 앞의 셋까지)
 * @property {string} [picture]  glyph 대신 그릴 이미지를 찾을 글자 (예: 사진 주소). 명령어의 picture(key)로 받아 그린다 (ui/picture.js).
 *   받기 전·받지 못하면 glyph의 첫 이모지를 둔다
 * @property {unknown} value        pick·run에 돌려줄 값
 * @property {Candidate[]} [options] 두 번째 단계 후보 (예: 멤버의 여러 계정). 둘 이상이면 고를 때 목록이 이것으로 바뀌고 Esc는 첫 단계로
 *
 * @typedef {object} CandidateGroup
 * @property {string} name
 * @property {Candidate[]} candidates
 *
 * 입력 필드에서 enter·pick이 돌려줄 수 있는 것. 없으면 아무것도 하지 않는다. Promise여도 된다
 * - write: 명령어 글자(`/`부터 커서까지)를 바꿔 쓴다. 문자열은 글자, { html, text }는 rich 칸에 html·plain 칸에 text.
 *   html 안의 `<span data-caret></span>` 자리에 커서를 둔다(없으면 넣은 것 뒤). html이 인라인 요소로 끝나면 이어 친 글자는 그 요소 밖에 들어간다
 * - remove: 명령어 글자를 지운다
 * - open: 'list' 인자 없는 suggest 결과를 목록으로, 'grid' 검색창과 그리드를 연다 (enter에서)
 * 명령어 글자가 그 사이 바뀌었으면 쓰거나 지우지 않는다
 * @typedef {void | { write: string | { html: string, text: string } } | { remove: true } | { open: 'list' | 'grid' }
 *   | Promise<void | { write: string | { html: string, text: string } } | { remove: true } | { open: 'list' | 'grid' }>} Result
 *
 * @typedef {object} FieldContext
 * @property {string} name          친 이름 (별명일 수도 있다)
 * @property {string} args
 * @property {Record<string, true | string>} flags
 * @property {boolean} rich         HTML을 넣을 수 있는 칸인지
 * @property {boolean} ctrl         Ctrl+Enter로 골랐는지 (list.ctrlEnter가 있을 때만)
 * @property {string} text          명령어 글자 (`/`부터 커서까지). 다른 스크립트가 커서로 자리를 찾을 때 쓴다
 * @property {import('./field/text-field.js').Spot} spot  명령어를 친 칸의 커서. 칸을 직접 다룰 때만 쓴다
 * @property {number} start         `/` 위치
 * @property {number} end           명령어 끝(커서) 위치
 * @property {() => boolean} intact 명령어 글자가 아직 그 자리에 그대로 있는지
 * @property {(content: string | { html: string, text: string }) => boolean} write  명령어 글자를 바꿔 쓴다 (그대로일 때만)
 * @property {() => boolean} remove 명령어 글자를 지운다 (그대로일 때만)
 * @property {() => void} restoreCaret 커서를 명령어 뒤로 돌린다 (글자가 바뀌었으면 칸에 포커스만)
 */

/** @type {Set<CommandDef>} */
const registry = new Set();
/** 명령어 팔레트가 목록을 리렌더하게 한다 @type {Set<() => void>} */
const listeners = new Set();
/** 입력 필드 실행부가 그 명령어의 열린 목록을 다시 맞추게 한다 @type {Set<(command: CommandDef) => void>} */
const refreshers = new Set();

/**
 * signal이 abort될 때까지 set에 둔다. 넣고 뺄 때마다 onChange를 호출한다
 * @template T @param {Set<T>} set @param {T} item @param {AbortSignal} signal @param {() => void} [onChange]
 */
function addUntilAbort(set, item, signal, onChange) {
  if (signal.aborted) return;
  set.add(item);
  onChange?.();
  signal.addEventListener(
    'abort',
    () => {
      set.delete(item);
      onChange?.();
    },
    { once: true },
  );
}

/** 켜진 명령어 (이름순) @param {Iterable<CommandDef>} items @returns {CommandDef[]} */
const byName = (items) => [...items].filter((c) => c.enabled?.() !== false).sort((a, b) => a.name.localeCompare(b.name));

/**
 * @param {CommandDef} command
 * @param {AbortSignal} signal abort되면 목록에서 뺀다
 * @returns {{ refresh: () => void }} refresh: suggest가 쓰는 데이터를 새로 받았을 때 열린 목록·그리드·팔레트를 다시 맞춘다
 */
export function registerCommand(command, signal) {
  addUntilAbort(registry, command, signal, notify);
  return {
    refresh() {
      if (signal.aborted) return;
      notify();
      for (const fn of refreshers) fn(command);
    },
  };
}

/** 명령어 팔레트에서 쓸 수 있는 명령어 (이름순) */
export function listCommands() {
  return byName(registry).filter((c) => c.places.includes('palette'));
}

/**
 * 입력 필드에서 쓸 수 있는 명령어 (이름순)
 * @param {boolean} rich HTML을 넣을 수 있는 칸이면 true (body), 아니면 false (comment)
 */
export function listFieldCommands(rich) {
  return byName(registry).filter((c) => c.places.includes(rich ? 'body' : 'comment'));
}

/** 이름과 별명 @param {CommandDef} c */
export const namesOf = (c) => [c.name, ...(c.aliases ?? [])];

/**
 * 명령어 팔레트 목록이 바뀔 때마다 호출한다
 * @param {() => void} fn
 * @param {AbortSignal} signal
 */
export function onCommandsChange(fn, signal) {
  addUntilAbort(listeners, fn, signal);
}

/**
 * 명령어의 refresh()가 불릴 때마다 호출한다 (입력 필드 실행부)
 * @param {(command: CommandDef) => void} fn
 * @param {AbortSignal} signal
 */
export function onCommandRefresh(fn, signal) {
  addUntilAbort(refreshers, fn, signal);
}

function notify() {
  for (const fn of listeners) fn();
}

/**
 * suggest 결과를 한 모양으로
 * @param {SuggestResult | undefined} result
 * @returns {{ candidates: Candidate[], groups: CandidateGroup[] | null, hint: string }}
 */
export function readSuggest(result) {
  if (!result) return { candidates: [], groups: null, hint: '' };
  if (Array.isArray(result)) return { candidates: result, groups: null, hint: '' };
  if ('groups' in result) return { candidates: result.groups.flatMap((g) => g.candidates), groups: result.groups, hint: '' };
  return { candidates: [], groups: null, hint: result.hint };
}

/**
 * 팔레트에 친 텍스트(`/이름 인자`)를 나눈다
 * @param {string} text
 */
export function parseCommandLine(text) {
  const m = text.match(/^\/(\S*)(\s[\s\S]*)?$/);
  if (!m) return null;
  // rest는 이름 뒤 글자 그대로 (플래그는 명령어를 정한 뒤 command-line.js의 parseArgs로 읽는다)
  return { name: m[1].toLowerCase(), args: (m[2] ?? '').trim(), rest: m[2] ?? '', hasArgs: m[2] !== undefined };
}

/**
 * 이름이 맞는 명령어. 이름을 끝까지 쳤으면(뒤에 공백) 정확히 같은 것만, 아니면 앞부분이 같은 것을 고른다
 * @param {CommandDef[]} commands
 * @param {string} name
 * @param {boolean} exact
 */
export function matchCommands(commands, name, exact) {
  if (exact) return commands.filter((c) => namesOf(c).includes(name));
  // 정확히 같은 이름을 먼저 둔다
  const hits = commands.filter((c) => namesOf(c).some((n) => n.startsWith(name)));
  return hits.sort((a, b) => Number(namesOf(b).includes(name)) - Number(namesOf(a).includes(name)));
}
