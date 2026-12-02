import { readCaret } from './field/text-field.js';
import { isTypedSlash } from './field/typed-slash.js';

/**
 * 명령어 이름 뒤의 플래그와 인자를 읽는다. 명령어 팔레트(palette)와 입력 필드 명령어(field)가 함께 쓴다.
 *
 * 문법: `/<이름> [플래그 묶음]... [인자]`
 * - 플래그는 이름 바로 뒤에만 쓴다. `-` 뒤에 영문 소문자를 하나 이상 쓰고(`-g`), 묶어 쓸 수 있다(`-gs` = `-g -s`).
 *   `-[a-z]+` 모양이 아닌 토큰이 처음 나오면 거기서부터 끝까지 인자로 본다 (`/tw 페코 -g`의 `-g`는 인자다).
 * - 값을 받는 플래그(FlagSpec.value)는 공백 뒤의 다음 토큰을 값으로 받는다(`-n 3`). 그 토큰은 `-`로 시작해도 값이다.
 *   묶음에서는 마지막 글자만 값을 받을 수 있다(`-gn 3`은 되고 `-ng 3`은 오류). 붙여 쓰기(`-n3`)는 받지 않는다.
 * - `--`를 쓰면 플래그를 끝낸다. 그 뒤는 `-`로 시작해도 인자다 (`/cc -- -1500`).
 * - 없는 플래그는 무시하고 실행한다(옵션 바에 경고색 칩으로 알린다). 같은 플래그를 두 번 쓰기, 값이 빠진 플래그는 오류다.
 *   오류면 명령어는 실행하지 않고 힌트를 보인다.
 * - 플래그를 등록하지 않은 명령어는 이름 뒤 글자를 모두 인자로 본다 (`-`로 시작해도).
 */

/**
 * @typedef {object} FlagSpec
 * @property {string} key          `-` 뒤에 치는 영문 소문자 한 글자. 예: 'g'
 * @property {string} description  목록·안내에 보일 짧은 설명
 * @property {string} [value]      값을 받는 플래그면 그 값의 이름. 예: '<개수>' (안내·사용법에 보인다)
 */

/**
 * 받는 인자. 사용자에게 '인자'라는 말 대신 명령어마다 하는 일(label)과 넣을 것(type)으로 보인다
 * @typedef {object} ArgSpec
 * @property {string} label  앞 글자 (예: '검색어', '금액', '장수'). 상태 표시줄에는 `${label} 입력`으로 보인다
 * @property {string} type   점선 칩에 쓸 넣을 것 (예: '이름 | 기수 | 별명', '예: 1500원', '숫자'). 여러 가지는 ' | '로 나눈다. 괄호 없이 쓴다
 */

/**
 * @typedef {object} ParsedArgs
 * @property {Record<string, true | string>} flags  친 플래그. 값을 받지 않으면 true, 받으면 그 값
 * @property {string} args          플래그 뒤의 인자 (앞뒤 공백 제거)
 * @property {string} rawArgs       플래그 뒤의 인자 (끝 공백 그대로)
 * @property {string | null} error  오류 힌트. 없으면 null
 * @property {Typing | null} typing 끝에서 치는 중인 것. 아니면 null
 * @property {FlagSpec | null} waiting 끝에서 값을 기다리는 플래그 (`-n`·`-n `). 아니면 null
 * @property {string[]} unknown     친 글자 중 없는 플래그 (예: ['x']). 오류가 아니라 무시한다
 *
 * @typedef {{ kind: 'flags', token: string } | { kind: 'value', flag: FlagSpec }} Typing
 *   flags: 플래그 묶음을 치는 중 (공백을 아직 안 쳤다. `-`만 쳤을 때도). value: 값을 받는 플래그 뒤에서 값을 기다린다
 */

const FLAG_TOKEN_RE = /^-[a-z]+$/;

/**
 * @param {string} text 이름 바로 뒤의 글자 (앞 공백 포함·생략 모두 된다)
 * @param {FlagSpec[]} [specs] 그 명령어의 플래그
 * @returns {ParsedArgs}
 */
export function parseArgs(text, specs = []) {
  /** @type {ParsedArgs} */
  const out = { flags: {}, args: '', rawArgs: '', error: null, typing: null, waiting: null, unknown: [] };
  const rest = (from) => {
    out.rawArgs = text.slice(from).replace(/^\s+/, '');
    out.args = out.rawArgs.trim();
  };
  if (!specs.length) {
    rest(0);
    return out;
  }
  const endsWithSpace = /\s$/.test(text);
  const tokens = [...text.matchAll(/\S+/g)];
  /** 값을 기다리는 플래그 @type {FlagSpec | null} */
  let want = null;
  for (let t = 0; t < tokens.length; t += 1) {
    const { 0: token, index } = tokens[t];
    const isLast = t === tokens.length - 1;
    if (want) {
      out.flags[want.key] = token;
      want = null;
      continue;
    }
    if (token === '--') {
      rest(index + 2);
      return out;
    }
    // 끝에서 `-`만 쳤으면 플래그를 치기 시작한 것으로 본다
    if (token === '-' && isLast && !endsWithSpace) {
      out.typing = { kind: 'flags', token };
      return out;
    }
    if (!FLAG_TOKEN_RE.test(token)) {
      rest(index);
      return out;
    }
    const keys = token.slice(1);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const spec = specs.find((s) => s.key === key);
      if (!spec) {
        if (!out.unknown.includes(key)) out.unknown.push(key);
      }
      else if (key in out.flags) out.error ??= `-${key}을(를) 두 번 썼습니다`;
      else if (spec.value && i < keys.length - 1) out.error ??= `-${key}은(는) 값(${spec.value})을 받으므로 묶음의 마지막에 써야 합니다`;
      else if (spec.value) want = spec;
      else out.flags[key] = true;
    }
    if (isLast && !endsWithSpace) {
      out.typing = { kind: 'flags', token };
      out.waiting = want;
      return out;
    }
  }
  if (want) {
    out.typing = { kind: 'value', flag: want };
    out.waiting = want;
    out.error ??= `-${want.key} 뒤에 ${want.value}을(를) 쳐 주세요`;
  }
  return out;
}

/** 칩·목록에 쓰는 플래그 글자. 예: '-g', '-n <개수>' @param {FlagSpec} f */
export const flagText = (f) => (f.value ? `-${f.key} ${f.value}` : `-${f.key}`);

/**
 * 플래그 묶음을 치는 중일 때 더 칠 수 있는 플래그. 이미 쓴 것은 빼고, 값을 기다리는 플래그 뒤(`-n`)에는 묶을 수 없으므로 없다
 * @param {FlagSpec[]} specs @param {ParsedArgs} line
 */
export function remainingFlags(specs, line) {
  if (line.waiting) return [];
  const typed = line.typing?.kind === 'flags' ? line.typing.token.slice(1) : '';
  return specs.filter((s) => !(s.key in line.flags) && !typed.includes(s.key));
}

/**
 * 옵션 바(ui/flag-line.js)에 보일 것. 칩에는 글자만 쓴다 (설명은 `-`를 친 뒤의 옵션 목록이 보인다)
 * - 쓴 옵션이 있으면 '쓴 옵션': 쓴 것(✓)·값을 기다리는 것·없는 것
 * - 없으면 all일 때만 '옵션': 쓸 수 있는 옵션 모두. 아니면 null (숨김)
 * 잘못 썼으면 힌트를 함께 둔다. 값을 기다리는 중의 "값이 빠졌다"는 오류로 보지 않는다.
 * 없는 옵션은 무시하고 실행하므로 오류가 아니라 무시한다는 안내를 둔다
 * @param {FlagSpec[] | undefined} specs 그 명령어의 플래그
 * @param {ParsedArgs | null} line 친 것 (없으면 아무것도 안 쓴 것으로 본다)
 * 인자를 받는 명령어는 args를 넘기면 옵션 아래 줄에 받는 것(`검색어 [이름 | 기수 | 별명]`)도 보인다.
 * @param {{ all?: boolean, allLabel?: string, args?: ArgSpec, noneLabel?: string }} [opts]
 *   allLabel: all일 때 칩 앞 글자 (기본 '옵션'). args: 받는 인자. noneLabel: 옵션이 없는 명령어일 때 보일 글자 (예: '옵션 없음')
 * @returns {import('./ui/flag-line.js').FlagLine | null}
 */
export function flagLine(specs, line, { all = false, allLabel = '옵션', args, noneLabel } = {}) {
  const flags = specs?.length ? optionChips(specs, line, all, allLabel) : noneLabel ? { label: noneLabel, chips: [] } : null;
  const arg = args ? { label: args.label, text: args.type } : null;
  if (!flags && !arg) return null;
  return { label: '', chips: [], ...flags, arg };
}

/** flagLine의 옵션 부분 @returns {import('./ui/flag-line.js').FlagLine | null} */
function optionChips(specs, line, all, allLabel) {
  /** @type {import('./ui/flag-line.js').FlagChip[]} */
  const chips = [];
  for (const s of specs) {
    const v = line?.flags[s.key];
    if (v !== undefined) chips.push({ text: v === true ? `-${s.key}` : `-${s.key} ${v}`, kind: 'on' });
  }
  if (line?.waiting) chips.push({ text: flagText(line.waiting), kind: 'wait' });
  for (const k of line?.unknown ?? []) chips.push({ text: `-${k}`, kind: 'bad' });
  const ignored = line?.unknown.length ? `${line.unknown.map((k) => `-${k}`).join(' ')}은(는) 없는 옵션이라 무시합니다` : null;
  const message = (line && !(line.typing?.kind === 'value') ? line.error : null) ?? ignored;
  if (chips.length || message) return { label: '쓴 옵션', chips, message };
  return all ? { label: allLabel, chips: specs.map((s) => ({ text: flagText(s) })) } : null;
}

/**
 * 명령어가 받는 것을 사용법 글자로 (예: '검색어 [이름 | 기수 | 별명]'). 옵션 바의 받는 것 줄과 같은 내용이다
 * @param {ArgSpec | undefined} args
 */
export const argsText = (args) => (args ? `${args.label} [${args.type}]` : '');

/**
 * 받는 것(args)과 그 밖의 사용법(usage)을 이은 글자 (예: '검색어 [이름 | 기수 | 별명] · Enter 그리드 피커').
 * usage에는 받는 것을 다시 쓰지 않는다
 * @param {{ args?: ArgSpec, usage?: string }} command
 */
export const usageText = (command) => [argsText(command.args), command.usage].filter(Boolean).join(' · ');

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * @typedef {object} FieldCommandLine
 * @property {import('./field/text-field.js').Spot} spot
 * @property {number} start   '/' 위치
 * @property {number} end     커서 위치
 * @property {string} name    친 이름 (별명일 수도 있다)
 * @property {string} rest    이름 뒤 글자 그대로
 * @property {ParsedArgs} line
 */

/**
 * 입력 필드(본문·댓글창) 커서 바로 앞의 `/<이름> [플래그]... [인자]`를 읽는다.
 * 줄 처음이나 공백 뒤의 `/`, 사용자가 직접 친 `/`(field/typed-slash.js)만 인정한다. 없으면 null
 * @param {string[]} names 이름과 별명
 * @param {FlagSpec[]} [flags]
 * @returns {FieldCommandLine | null}
 */
export function readFieldCommand(names, flags = []) {
  const spot = readCaret();
  if (!spot) return null;
  const found = matchFieldCommand(spot.before, names, flags);
  if (!found || !isTypedSlash(spot, found.start)) return null;
  return { spot, end: spot.caret, ...found };
}

/**
 * 커서 앞 글자 끝의 `/<이름> [플래그]... [인자]`를 읽는다. 직접 친 `/`인지는 보지 않는다 (readFieldCommand가 본다)
 * @param {string} before 커서 앞 글자
 * @param {string[]} names 이름과 별명
 * @param {FlagSpec[]} [flags]
 * @returns {{ start: number, name: string, rest: string, line: ParsedArgs } | null}
 */
export function matchFieldCommand(before, names, flags = []) {
  const m = before.match(fieldCommandRe(names));
  if (!m) return null;
  return { start: m.index + m[1].length, name: m[2], rest: m[3], line: parseArgs(m[3], flags) };
}

/** @type {Map<string, RegExp>} */
const reCache = new Map();
/**
 * `(앞 공백)/(이름)(이름 뒤 글자)`. 이름 뒤는 공백으로 시작해야 한다.
 * 이름 뒤 토큰은 `/`로 시작하지 않는다. 앞에 친 같은 명령어(`/tw a /tw b`의 앞쪽)가 아니라 커서에 가장 가까운 것을 읽기 위해서다
 * @param {string[]} names
 */
function fieldCommandRe(names) {
  const key = names.join('|');
  let re = reCache.get(key);
  if (!re) {
    // 이름 뒤 공백에 줄바꿈은 넣지 않는다 (`/tw` 다음 줄은 명령어가 아니다)
    re = new RegExp(`(^|\\s)\\/(${names.map(escapeRe).join('|')})((?:[^\\S\\n]+[^\\s/]\\S*)*[^\\S\\n]*)$`);
    reCache.set(key, re);
  }
  return re;
}
