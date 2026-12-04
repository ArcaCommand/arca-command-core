import { log, error } from '../../platform/log.js';
import { createKeyRouter } from '../../platform/ime-keys.js';
import { readCaret, isCommandField, leaveSummary, leaveDetailsAfterDown, inSummary } from './text-field.js';
import { isTypedSlash, keepTypedSlash, forgetTypedSlash } from './typed-slash.js';
import { listFieldCommands, namesOf, onCommandRefresh, readSuggest } from '../registry.js';
import { readFieldCommand, parseArgs, remainingFlags, flagLine, flagText, usageText } from '../command-line.js';
import { Picker } from '../ui/picker/picker.js';
import { drawPicture } from '../ui/picture.js';
import { setupFieldTransforms } from './transform.js';

/**
 * 입력 필드(본문·댓글창) 명령어의 실행부. 등록한 명령어(registerCommand, places에 body·comment)를
 * 사용자가 직접 친 `/`에서 읽어, 커서 아래 피커 하나로 단계마다 보인다:
 *
 * - names: `/`와 이름 앞부분. 이름이 맞는 명령어. 끝까지 친 명령어는 강조하고, Enter는 그 명령어의 enter
 * - flags: 이름 뒤 `-`를 치는 중. 더 쓸 수 있는 옵션
 * - args: 이름(과 옵션) 뒤 공백. 목록 없이 상태 표시줄·옵션 바만. Enter는 그 명령어의 enter
 * - live: 인자를 치는 중(토큰 하나, 뒤 공백 없이). suggest 결과
 * - opened: 인자 없이 Enter로 연 목록 (enter: 'list'). 인자 없는 suggest 결과
 * - grid: 검색창과 그리드 (enter: 'grid'). 포커스가 검색창으로 가고, 키는 피커가 받는다
 * - options: 두 번째 단계 후보 (Candidate.options). Esc는 앞 단계(목록이나 그리드)로
 *
 * 명령어는 무엇을 보일지(suggest)·무엇을 할지(enter·pick)만 정하고, 키·IME·`/` 검사·옵션 바·글자 바꾸기는 여기서 한다.
 * @param {AbortSignal} signal abort되면(HMR) 피커와 핸들러를 거둔다
 */
export function setupFieldCommands(signal) {
  /** @type {View | null} */
  let view = null;
  /** 마지막으로 호출한 suggest의 순번. 늦게 온(앞서 호출한) 결과는 버린다 */
  let suggestSeq = 0;
  /** 지금 처리하는 Enter에 Ctrl(맥은 Cmd)이 눌렸는지 */
  let ctrlHeld = false;

  const picker = new Picker(
    {
      name: 'command-list',
      title: '명령어 목록',
      emptyText: '',
      listHint: (active) => hintFor(view, active, picker.current, picker.results.length),
      glyph: (c) => c.glyph ?? '',
      picture: (c, emoji) => drawPicture(view?.def?.picture, c.picture, emoji),
      detail: (c) => c.detail ?? '',
    },
    {
      onPick: (c) => onPick(/** @type {Candidate} */ (c)),
      onClose(reason) {
        const v = view;
        view = null;
        if (v && (v.kind === 'grid' || (v.kind === 'options' && v.fromGrid))) {
          // 바깥을 눌러 닫았으면 사용자가 옮긴 커서를 그대로 둔다
          if (reason === 'escape') restoreCaret(v.cmd);
          forgetTypedSlash(v.cmd);
        } else if (reason === 'escape') {
          // 닫은 `/`는 잊는다. 이어 쳐도 다시 열지 않고, 이름 뒤 Enter도 아무것도 하지 않는다
          forgetTypedSlash(v?.cmd ?? read()?.cmd);
        }
      },
      onQuery: (q) => view?.kind === 'grid' && showGrid(view, q),
    },
  );

  // ── 읽기 ──

  /**
   * 커서 바로 앞의 명령어와 단계. 목록·그리드를 연 단계(opened·grid·options)는 읽지 않는다
   * @returns {View | null}
   */
  function read() {
    const spot = readCaret();
    if (!spot) return null;
    const commands = listFieldCommands(spot.rich);
    const m = spot.before.match(PREFIX_RE);
    if (m) {
      const start = m.index + m[1].length;
      if (!isTypedSlash(spot, start)) return null;
      const typed = m[2].toLowerCase();
      const hits = commands.filter((c) => namesOf(c).some((n) => n.startsWith(typed)));
      if (!hits.length) return null;
      const exact = (typed && commands.find((c) => namesOf(c).includes(typed))) || null;
      // 이름을 끝까지 친 명령어를 맨 위에 둔다
      if (exact) hits.sort((a, b) => Number(b === exact) - Number(a === exact));
      const line = parseArgs('', exact?.flags);
      const cmd = { spot, start, end: spot.caret, text: `/${m[2]}`, name: m[2], line };
      return { kind: 'names', cmd, def: exact, typed, hits };
    }
    for (const def of commands) {
      const f = readFieldCommand(namesOf(def), def.flags ?? []);
      if (!f) continue;
      const { line } = f;
      const cmd = { spot: f.spot, start: f.start, end: f.end, text: `/${f.name}${f.rest}`, name: f.name, line };
      if (line.typing) {
        const flags = remainingFlags(def.flags ?? [], line);
        // 값을 기다리는 중의 "값이 빠졌다"는 오류가 아니다
        const bad = line.typing.kind === 'flags' && !!line.error;
        // 더 칠 옵션이 없고 인자가 꼭 필요한 명령어면 목록 없이 둔다
        if (!flags.length && !bad && !line.waiting && !def.optionalArgs && !def.noArgs) return null;
        const token = line.typing.kind === 'flags' ? line.typing.token : '';
        return { kind: 'flags', cmd, def, flags, token, bad };
      }
      // 이름 뒤에 공백만 쳤다 (rest가 비면 위 PREFIX_RE가 맞는다)
      if (!line.args) return def.noArgs ? null : { kind: 'args', cmd, def };
      // 인자는 공백 없는 토큰 하나를 치는 동안만 후보를 보인다 (뒤에 공백을 치면 닫는다)
      if (!def.suggest || !/^\S+$/.test(line.rawArgs)) return null;
      return { kind: 'live', cmd, def };
    }
    return null;
  }

  /** 두 명령어 글자가 같은 자리의 같은 글자인지 @param {Cmd} a @param {Cmd} b */
  const sameText = (a, b) => a.spot.same(b.spot) && a.start === b.start && a.text === b.text;

  /** 명령어 글자가 그 자리에 그대로 있는지 @param {Cmd} cmd */
  const isIntact = (cmd) => cmd.spot.text(cmd.start, cmd.end) === cmd.text;

  /** @param {Cmd} cmd */
  const rectOf = (cmd) => cmd.spot.rect(cmd.start, cmd.end);

  // ── 그리기 ──

  /**
   * 커서 위치를 보고 목록을 열거나 닫는다
   * @param {boolean} [force] 글자가 같아도 리렌더한다 (데이터를 새로 받았을 때)
   */
  function refresh(force = false) {
    if (view?.kind === 'grid') return;
    const now = read();
    // 연 목록(Enter로 연 목록·두 번째 단계)은 명령어 글자가 그대로인 동안 둔다
    if (view && STICKY.has(view.kind) && now && sameText(view.cmd, now.cmd)) {
      picker.place(rectOf(view.cmd));
      if (force) render(view);
      return;
    }
    if (!now) {
      close();
      return;
    }
    const same = picker.isOpen && view && view.kind === now.kind && view.def === now.def && sameText(view.cmd, now.cmd);
    if (!same) view = now;
    picker.open('inline', rectOf(view.cmd));
    if (!same || force) render(view);
  }

  /** 소리 없이 닫는다 (`/`는 잊지 않는다) */
  function close() {
    view = null;
    picker.close();
  }

  /** @param {View} v */
  function render(v) {
    picker.setTitle(v.def?.list?.title ?? '명령어 목록', v.def?.list?.placeholder);
    switch (v.kind) {
      case 'names':
        return renderNames(v);
      case 'flags':
        return renderFlags(v);
      case 'args':
        return renderArgs(v);
      case 'options':
        picker.options.emptyText = '';
        picker.setFlags(flagLine(v.def.flags, v.cmd.line));
        picker.setResults(v.parent.options.map(toResult));
        picker.setActive(0, false);
        return;
      default:
        return renderCandidates(v);
    }
  }

  /** @param {View} v */
  function renderNames(v) {
    picker.options.emptyText = '';
    // 이름을 끝까지 친 명령어에 옵션이 있으면 쓸 수 있는 옵션을 칩으로 보인다 (설명은 `-`를 친 뒤)
    picker.setFlags(v.def ? flagLine(v.def.flags, null, { all: true, args: v.def.args }) : null);
    picker.setResults(
      v.hits.map((c) =>
        toResult({
          label: `/${c.name}  ${c.description}`,
          title: `/${c.name} ${c.description}`,
          glyph: c.glyph,
          detail: c.aliases?.length ? c.aliases.map((a) => `/${a}`).join(' · ') : '',
          hit: v.typed && c.name.startsWith(v.typed) ? [1, v.typed.length] : null,
          value: c,
        }),
      ),
    );
    // 끝까지 친 명령어는 강조만 한다 (Enter는 그 명령어의 enter)
    if (v.def) picker.setActive(0, false);
  }

  /** @param {View} v */
  function renderFlags(v) {
    const { waiting } = v.cmd.line;
    // 더 칠 플래그가 없으면 목록 대신 상태 표시줄에 칠 것을 보인다 (Picker는 옵션을 복사해 두므로 picker.options를 바꾼다)
    picker.options.emptyText = waiting
      ? `${v.token ? '공백 뒤 ' : ''}${waiting.value} 치기 · Esc 닫기`
      : v.bad
      ? 'Backspace로 지우기 · Esc 닫기'
      : moreHint(v.def);
    picker.setFlags(flagLine(v.def.flags, v.cmd.line, { args: v.def.args }));
    picker.setResults(
      v.flags.map((f) => toResult({ label: `${flagText(f)}  ${f.description}`, title: `${flagText(f)} ${f.description}`, glyph: '🏷️', value: f })),
    );
  }

  /** 인자 입력 단계: 목록 줄 없이 상태 표시줄에 칠 인자를, 옵션 바에 옵션을 더 쓸 수 있는지 보인다 @param {View} v */
  function renderArgs(v) {
    const { def } = v;
    picker.options.emptyText = v.cmd.line.error ? 'Backspace로 지우기 · Esc 닫기' : argsHint(def);
    picker.setFlags(
      def.flags?.length
        ? flagLine(def.flags, v.cmd.line, { all: true, allLabel: '옵션 · -로 쓰기', args: def.args })
        : flagLine([], null, { noneLabel: '옵션 없음', args: def.args }),
    );
    picker.setResults([]);
  }

  /** 인자 후보(live)·Enter로 연 목록(opened) @param {View} v */
  function renderCandidates(v) {
    const { line } = v.cmd;
    // 쓴 옵션·잘못 쓴 힌트는 옵션 바에 보인다. 잘못 썼으면 후보 대신 지우는 키를 보인다
    picker.setFlags(flagLine(v.def.flags, line));
    if (line.error) {
      picker.options.emptyText = 'Backspace로 지우기 · Esc 닫기';
      picker.setResults([]);
      return;
    }
    return suggest(v, { args: line.args, flags: line.flags, view: 'list' }, (r) => {
      picker.options.emptyText = r.hint || v.def.list?.empty || '';
      picker.setResults(r.candidates.map(toResult));
    });
  }

  /** 검색창과 그리드. 검색어가 없으면 그룹, 있으면 점수순 @param {View} v @param {string} q */
  function showGrid(v, q) {
    return suggest(v, { args: q, flags: v.cmd.line.flags, view: 'grid' }, (r) => {
      picker.options.emptyText = r.hint || v.def.list?.empty || '';
      if (r.groups) picker.setGroups(r.groups.map((g) => ({ name: g.name, results: g.candidates.map(toResult) })));
      else picker.setResults(r.candidates.map(toResult));
    });
  }

  /**
   * 명령어의 suggest를 호출하고 결과를 show에 넘긴다. Promise면(다른 스크립트의 명령어) 받은 뒤에, 그 사이 단계가 바뀌었거나
   * 더 새로 호출한 것이 있으면 버린다. 결과를 그린 뒤 끝나는 Promise를 돌려준다
   * @param {View} v @param {import('../registry.js').SuggestContext} ctx @param {(r: ReturnType<typeof readSuggest>) => void} show
   */
  function suggest(v, ctx, show) {
    const seq = ++suggestSeq;
    const fail = (e) => {
      error(`명령어 후보 오류: /${v.def.name}`, e);
      return undefined;
    };
    let result;
    try {
      result = v.def.suggest?.(ctx);
    } catch (e) {
      result = fail(e);
    }
    return Promise.resolve(result)
      .catch(fail)
      .then((r) => {
        if (seq !== suggestSeq || view !== v || signal.aborted) return;
        show(readSuggest(r));
      });
  }

  // ── 고르기·실행 ──

  /** @param {Candidate} c */
  function onPick(c) {
    const v = view;
    if (!v) return;
    if (v.kind === 'names') fill(v, /** @type {any} */ (c.value));
    else if (v.kind === 'flags') fillFlag(v, /** @type {any} */ (c.value));
    else choose(v, c);
  }

  /**
   * 후보를 골랐다. 두 번째 단계 후보가 둘 이상이면 그것을 보이고, 아니면 명령어의 pick을 호출한다
   * @param {View} v @param {Candidate} c
   */
  function choose(v, c) {
    const fromGrid = v.kind === 'grid' || (v.kind === 'options' && v.fromGrid);
    if (!ctrlHeld && v.kind !== 'options' && (c.options?.length ?? 0) > 1) {
      const next = { kind: 'options', cmd: v.cmd, def: v.def, parent: c, back: v, fromGrid };
      if (v.kind === 'grid') {
        // 그리드는 이름이 안 보이므로 두 번째 단계는 명령어 아래 목록으로 보인다. 포커스는 입력 필드로 돌린다
        view = null;
        picker.close();
        restoreCaret(v.cmd);
      }
      view = /** @type {View} */ (next);
      picker.open('inline', rectOf(v.cmd));
      render(view);
      return;
    }
    const choice = c.options?.length === 1 ? c.options[0] : c;
    const ctrl = ctrlHeld;
    // Ctrl+Enter는 목록을 둔 채 고른다 (예: 계정을 배경 탭으로 열고, 확인한 뒤 Enter로 넣는다)
    if (!ctrl) {
      close();
      if (fromGrid) restoreCaret(v.cmd);
    }
    apply(v, () => v.def.pick?.(choice, contextOf(v, ctrl)));
  }

  /**
   * 인자 없이 Enter를 쳤을 때 그 명령어의 enter. 처리했으면 true
   * @param {View} v names(이름을 끝까지 친)·flags·args 단계
   */
  function runEnter(v) {
    const { def, cmd } = v;
    if (!def?.enter || cmd.line.error || cmd.line.waiting) return false;
    if (def.enter === 'list') openList(v);
    else if (def.enter === 'grid') openGrid(v);
    else {
      const run = def.enter;
      close();
      apply(v, () => run(contextOf(v, false)));
    }
    return true;
  }

  /** @param {View} v */
  function openList(v) {
    view = { kind: 'opened', cmd: v.cmd, def: v.def };
    picker.open('inline', rectOf(v.cmd));
    render(view);
  }

  /** @param {View} v */
  function openGrid(v) {
    view = null;
    picker.close();
    view = { kind: 'grid', cmd: v.cmd, def: v.def };
    picker.setTitle(v.def.list?.title ?? v.def.description, v.def.list?.placeholder);
    picker.open('full', rectOf(v.cmd), '');
    // 쓴 옵션(`-g`)을 옵션 바에 보인다. 안 썼으면 숨긴다
    picker.setFlags(flagLine(v.def.flags, v.cmd.line));
    showGrid(view, '');
  }

  /** 두 번째 단계에서 앞 단계로 돌아간다 @param {View} v */
  function back(v) {
    if (v.back.kind === 'grid') {
      openGrid(v.back);
      return;
    }
    const prev = (view = v.back);
    // 고르던 후보를 다시 강조한다 (후보는 다시 받으므로 값을 글자로 견준다)
    const same = (c) => c.label === v.parent.label && JSON.stringify(c.value) === JSON.stringify(v.parent.value);
    Promise.resolve(render(prev)).then(() => {
      if (view !== prev) return;
      const i = picker.results.findIndex((r) => same(r.item));
      if (i >= 0) picker.setActive(i);
    });
  }

  /**
   * 명령어가 돌려준 결과대로 한다. Promise면 끝난 뒤에
   * @param {View} v @param {() => import('../registry.js').Result} call
   */
  function apply(v, call) {
    let result;
    try {
      result = call();
    } catch (e) {
      error(`명령어 오류: /${v.def.name}`, e);
      return;
    }
    if (result && typeof (/** @type {any} */ (result).then) === 'function') {
      /** @type {Promise<any>} */ (result).then((r) => applyResult(v, r)).catch((e) => error(`명령어 오류: /${v.def.name}`, e));
    } else {
      applyResult(v, result);
    }
  }

  /** @param {View} v @param {any} r */
  function applyResult(v, r) {
    if (!r || signal.aborted) return;
    if ('write' in r) write(v.cmd, r.write);
    else if (r.remove) remove(v.cmd);
    else if (r.open === 'list') openList(v);
    else if (r.open === 'grid') openGrid(v);
  }

  /**
   * 명령어 글자를 바꿔 쓴다. 그 사이 글자가 바뀌었으면 쓰지 않는다 (엉뚱한 글자를 지우지 않게)
   * @param {Cmd} cmd @param {string | { html: string, text: string }} content
   */
  function write(cmd, content) {
    if (!isIntact(cmd)) return false;
    // 실행 취소 한 번에 명령어를 치기 전으로 돌아가게 명령어 글자를 지운 상태도 단계로 남긴다
    cmd.spot.write(cmd.start, cmd.end, content, { removeFirst: true });
    return true;
  }

  /** 명령어 글자를 지운다. 그 사이 글자가 바뀌었으면 지우지 않는다 @param {Cmd} cmd */
  function remove(cmd) {
    if (!isIntact(cmd)) return false;
    cmd.spot.remove(cmd.start, cmd.end);
    return true;
  }

  /** 커서를 명령어 뒤로 되돌린다 @param {Cmd} cmd */
  function restoreCaret(cmd) {
    if (isIntact(cmd)) cmd.spot.setCaret(cmd.end);
    else cmd.spot.field.focus();
  }

  /** @param {View} v @param {boolean} ctrl @returns {import('../registry.js').FieldContext} */
  function contextOf(v, ctrl) {
    const { cmd } = v;
    return {
      name: cmd.name,
      args: cmd.line.args,
      flags: cmd.line.flags,
      rich: cmd.spot.rich,
      ctrl,
      text: cmd.text,
      spot: cmd.spot,
      start: cmd.start,
      end: cmd.end,
      intact: () => isIntact(cmd),
      write: (content) => write(cmd, content),
      remove: () => remove(cmd),
      restoreCaret: () => restoreCaret(cmd),
    };
  }

  /** 친 글자를 고른 명령어 이름으로 바꾸고, 인자가 없는 명령어면 실행한다 @param {View} v @param {import('../registry.js').CommandDef} def */
  function fill(v, def) {
    const { cmd } = v;
    // 그 사이 글자가 바뀌었으면 쓰지 않는다
    if (!isIntact(cmd)) return;
    close();
    // 별명 앞부분을 쳤으면(예: `/트`) 그 별명으로 채운다
    const alias = v.typed && !def.name.startsWith(v.typed) ? def.aliases?.find((a) => a.startsWith(v.typed)) : null;
    const name = `/${alias ?? def.name}`;
    // 인자 없이도 되는 명령어는 공백을 넣지 않는다 (이어서 공백·인자를 치거나 Enter를 친다)
    cmd.spot.replace(cmd.start, cmd.end, def.noArgs || def.optionalArgs ? name : `${name} `);
    // 고쳐 쓴 `/`도 사용자가 친 것으로 둔다
    keepTypedSlash(cmd.start);
    log(`명령어 채움: ${name}${def.noArgs ? ' → 실행' : ''}`);
    // 고쳐 쓰는 동안 온 input에서는 `/`를 아직 친 것으로 보지 못해 목록이 닫혀 있다. 이어 칠 것을 보이도록 다시 맞춘다
    refresh();
    // 인자가 없는 명령어는 채운 뒤 바로 실행한다
    if (def.noArgs && view?.def === def) runEnter(view);
  }

  /**
   * 치던 플래그 묶음 뒤에 고른 플래그 글자를 붙인다 (`-` → `-g `, `-g` → `-gs `).
   * 뒤에 꼭 칠 것(플래그 값·인자)이 있을 때만 공백도 붙인다
   * @param {View} v @param {import('../command-line.js').FlagSpec} flag
   */
  function fillFlag(v, flag) {
    const { cmd, def } = v;
    if (!isIntact(cmd)) return;
    close();
    const space = flag.value || !(def.noArgs || def.optionalArgs) ? ' ' : '';
    cmd.spot.replace(cmd.start, cmd.end, `${cmd.text}${flag.key}${space}`);
    keepTypedSlash(cmd.start);
    log(`옵션 채움: ${cmd.text}${flag.key}`);
    refresh(); // 위 fill과 같다
  }

  // ── 키 ──

  /**
   * names·flags 단계에서 Enter로 목록의 것을 채울지. 아니면 Enter는 그 명령어의 enter다.
   * 이름은 앞부분을 쳤거나 다른 후보를 골랐을 때, 옵션은 고른 것이 있거나 `-`만 쳤을 때 채운다
   */
  function canFill() {
    if (view?.kind === 'flags') return picker.active >= 0 || view.token === '-';
    if (view?.kind === 'names') return view.def ? picker.active >= 0 && picker.current?.value !== view.def : picker.active >= 0 || !!view.typed;
    return false;
  }

  /** 후보를 고르는 단계인지 */
  const choosing = () => !!view && (view.kind === 'live' || view.kind === 'opened' || view.kind === 'options');

  /** 처리했으면 true @param {string} key @param {boolean} shift */
  function handleKey(key, shift) {
    if (!picker.isOpen || !view) {
      // 접기 제목에서 ↓는 내용 첫 줄로 (Firefox는 제목에 머문다). 내용 마지막 줄에서 브라우저가 옮기지 못하면 접기 뒤 줄로
      if (key === 'ArrowDown' && !shift && !ctrlHeld) {
        if (leaveSummary()) return true;
        leaveDetailsAfterDown();
        return false;
      }
      // 목록이 닫혀 있어도(옵션 없는 `/d` 등) 이름 뒤 Enter는 그 명령어의 enter다
      if (key !== 'Enter' || shift || ctrlHeld) return false;
      const now = read();
      if (now && now.kind !== 'live' && runEnter(now)) return true;
      // 접기 제목에서 Enter는 내용 첫 줄로 (브라우저는 접기·제목을 하나 더 만들거나 제목 안에서 줄을 바꾼다)
      return leaveSummary();
    }
    const v = view;
    switch (key) {
      case 'Escape':
        if (v.kind === 'options') back(v);
        else picker.close('escape');
        return true;
      case 'Enter':
        if (shift) return false; // Shift+Enter는 명령어 없이 줄을 바꾼다
        if (ctrlHeld) return choosing() && !!v.def?.list?.ctrlEnter && picker.pick();
        if (choosing()) return picker.pick();
        if (canFill()) return picker.pick();
        return runEnter(v);
      case 'Tab':
        // 인자 입력 단계에는 고를 목록이 없다. 그 밖에는 후보가 없어도 Tab을 먹는다 (넘기면 포커스가 칸 밖으로 나간다)
        if (v.kind === 'args') return false;
        picker.tab(shift);
        return true;
      case 'ArrowUp':
      case 'ArrowDown':
        // 목록이 떠 있으면 ↑↓는 목록이 받는다. 끝에서 반대쪽 끝으로 돈다. ←→는 평소처럼 커서를 움직인다
        if (v.kind === 'args' || !picker.results.length) return false;
        picker.tab(key === 'ArrowUp');
        return true;
      default:
        return false;
    }
  }

  /** 한글 조합 중에 눌린 키를 조합이 끝난 뒤 처리할지 @param {string} key */
  function willHandle(key) {
    if (key === 'Enter') {
      if (picker.isOpen && view) {
        if (choosing()) return picker.results.length > 0;
        return canFill() || (!!view.def?.enter && view.kind !== 'live');
      }
      return composingName() || (!picker.isOpen && inSummary());
    }
    if (!picker.isOpen || !view) return key === 'ArrowDown' && inSummary();
    if (view.kind === 'args') return key === 'Escape';
    return ['Tab', 'Escape', 'ArrowUp', 'ArrowDown'].includes(key);
  }

  /**
   * 조합 중인 이름(`/설저` → `/설정`)인지. 마지막 글자를 뺀 앞부분이 enter가 있는 명령어 이름의 앞부분이면,
   * 조합이 끝난 뒤 그 이름이 될 수 있으므로 Enter를 미룬다
   */
  function composingName() {
    const spot = readCaret();
    const m = spot?.before.match(PREFIX_RE);
    if (!spot || !m || !m[2] || !isTypedSlash(spot, m.index + m[1].length)) return false;
    const typed = m[2].toLowerCase();
    const head = typed.slice(0, -1);
    return listFieldCommands(spot.rich).some((c) => c.enter && namesOf(c).some((n) => n.length >= typed.length && n.startsWith(head)));
  }

  const keys = createKeyRouter({ handle: handleKey, willHandle, beforeDeferred: () => refresh() });

  /** @param {KeyboardEvent} e */
  function onKeyDown(e) {
    if (view?.kind === 'grid') {
      // 검색창이 아닌 곳(포커스를 되찾아 간 에디터 등)으로 들어온 키도 피커가 처리한다
      if (!e.composedPath().includes(picker.host) && !e.ctrlKey && !e.altKey && !e.metaKey) picker.handleStrayKey(e);
      return;
    }
    if (!isCommandField(e.target) || e.altKey) return;
    const ctrl = e.ctrlKey || e.metaKey;
    // Ctrl 조합은 Ctrl+Enter만 본다 (Ctrl+Z 등은 그대로 둔다)
    if (ctrl && e.key !== 'Enter' && e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
    ctrlHeld = ctrl;
    // 본문 에디터는 지우기를 직접 처리해 input 이벤트가 오지 않을 때가 있다. 지운 뒤 `/`만 남으면 목록을 다시 연다
    if (e.key === 'Backspace' || e.key === 'Delete') setTimeout(() => !signal.aborted && refresh(), 0);
    keys.onKeyDown(e);
  }

  const inField = (e) => isCommandField(e.target);
  const capture = { capture: true, signal };
  // 사이트·에디터보다 먼저 받아야 Enter·Tab·Ctrl+Enter(댓글 등록 등)의 기본 동작을 막을 수 있다
  window.addEventListener('keydown', onKeyDown, capture);
  document.addEventListener('compositionend', (e) => inField(e) && keys.onCompositionEnd(), capture);
  document.addEventListener('input', (e) => inField(e) && refresh(), capture);
  // 커서가 명령어 밖으로 나가면 닫는다. 댓글창(textarea)의 selectionchange는 textarea에서 올라오므로 capture로 받는다
  document.addEventListener('selectionchange', () => picker.isOpen && refresh(), capture);
  window.addEventListener('scroll', () => picker.isOpen && view?.kind !== 'grid' && refresh(), capture);
  // 명령어가 데이터를 새로 받으면 그 명령어의 열린 목록·그리드를 다시 맞춘다
  onCommandRefresh((def) => {
    if (view?.def !== def) return;
    if (view.kind === 'grid') showGrid(view, picker.input.value);
    else if (view.kind !== 'options') refresh(true);
  }, signal);
  // 입력 변환: 위 input 핸들러가 명령어 목록을 맞춘 뒤에 받도록 뒤에 단다 (목록이 열려 있으면 변환하지 않는다)
  setupFieldTransforms(signal, () => picker.isOpen);
  signal.addEventListener('abort', () => picker.destroy(), { once: true });
}

// 줄 처음이나 공백 뒤의 `/`와 그 뒤에 친 이름 앞부분 (공백·`/`가 끼면 명령어가 아니다)
const PREFIX_RE = /(^|\s)\/([^\s/]*)$/;

/** 명령어 글자가 그대로인 동안 두는 단계 */
const STICKY = new Set(['opened', 'options']);

/**
 * @typedef {import('../registry.js').Candidate} Candidate
 * @typedef {object} Cmd
 * @property {import('./text-field.js').Spot} spot
 * @property {number} start  `/` 위치
 * @property {number} end    커서 위치
 * @property {string} text   `/`부터 커서까지의 글자. 그 사이 글자가 바뀌었는지 볼 때 쓴다
 * @property {string} name   친 이름
 * @property {import('../command-line.js').ParsedArgs} line
 * @typedef {object} View
 * @property {'names' | 'flags' | 'args' | 'live' | 'opened' | 'grid' | 'options'} kind
 * @property {Cmd} cmd
 * @property {import('../registry.js').CommandDef | null} def  그 명령어 (names 단계는 이름을 끝까지 쳤을 때만)
 * @property {string} [typed]   names: 친 이름 앞부분
 * @property {import('../registry.js').CommandDef[]} [hits]  names: 이름이 맞는 명령어
 * @property {import('../command-line.js').FlagSpec[]} [flags]  flags: 더 쓸 수 있는 옵션
 * @property {string} [token]   flags: 치는 중인 묶음
 * @property {boolean} [bad]    flags: 잘못 썼는지
 * @property {Candidate} [parent]  options: 고른 첫 단계 후보
 * @property {View} [back]      options: 앞 단계
 * @property {boolean} [fromGrid] options: 그리드에서 왔는지
 */

/** @param {Candidate} c @returns {import('../ui/picker/picker.js').PickerResult} */
const toResult = (c) => ({ item: c, name: c.label, label: c.title ?? c.label, chip: c.chip ?? '', hit: c.hit ?? null });

/** 이름·옵션을 채운 뒤 이어 칠 수 있는 것 (예: '이어서 치기 · Enter 그리드 피커') @param {import('../registry.js').CommandDef} def */
const moreHint = (def) => (def.usage ? `이어서 치기 · ${def.usage}` : '이어서 치기');

/** 인자 입력 단계의 상태 표시줄 (예: '검색어 입력 · Enter 그리드 피커') @param {import('../registry.js').CommandDef} def */
const argsHint = (def) => [`${def.args?.label ?? '이어서'} 입력`, def.usage].filter(Boolean).join(' · ');

/**
 * 상태 표시줄의 키 안내 (후보가 있을 때)
 * @param {View | null} v @param {boolean} active 강조된 후보가 있는지
 * @param {Candidate | null} current 강조된(없으면 첫) 후보 @param {number} count 후보 수
 */
function hintFor(v, active, current, count) {
  if (!v) return '';
  if (v.kind === 'names') {
    // 끝까지 친 명령어가 강조돼 있으면 이어 칠 것(사용법)을 알린다
    if (v.def && (!active || current?.value === v.def)) return v.def.optionalArgs ? moreHint(v.def) : usageText(v.def);
    if (active) return `Enter ${current?.value?.noArgs ? '실행' : '채우기'} · Tab·↑↓ 이동 · Esc 닫기`;
    return 'Tab·↑↓ 고르기 · 이름을 이어 치면 실행 · Esc 닫기';
  }
  if (v.kind === 'flags') {
    if (active) return 'Enter 옵션 채우기 · Tab·↑↓ 이동 · Esc 닫기';
    if (v.bad) return 'Backspace로 지우기 · Tab·↑↓ 다른 옵션 고르기 · Esc 닫기';
    if (v.token === '-') return 'Enter 첫 옵션 채우기 · Tab·↑↓ 고르기 · Esc 닫기';
    return moreHint(v.def);
  }
  const list = v.def?.list ?? {};
  const verb = list.verb ?? '넣기';
  const parts = [`Enter ${active ? '' : v.kind === 'options' ? '첫 항목 ' : '첫 후보 '}${verb}`];
  if (list.ctrlEnter) parts.push(`Ctrl+Enter ${list.ctrlEnter}`);
  // 후보가 하나뿐이면 옮길 곳이 없다
  if (count > 1) parts.push('Tab·↑↓ 이동');
  parts.push(v.kind === 'options' ? 'Esc 뒤로' : 'Esc 닫기');
  const text = parts.join(' · ');
  return v.kind === 'options' ? `${v.parent.label}: ${text}` : text;
}
