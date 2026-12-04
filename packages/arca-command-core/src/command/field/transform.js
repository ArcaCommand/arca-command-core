import { error } from '../../platform/log.js';
import { readCaret, isCommandField, readInlineEnd } from './text-field.js';
import { listTransforms, triggeredBy, readTransformResult, MAX_BEFORE } from '../transforms.js';

/**
 * 입력 변환의 실행부. 사용자가 입력 필드(본문·댓글창)에 글자를 칠 때마다 등록된 변환(transforms.js)을 차례로 부르고,
 * 처음으로 결과를 돌려준 변환대로 커서 앞 글자를 바꾼다.
 *
 * - 사용자가 친 글자(insertText)에서만 부른다. 붙여넣기·실행 취소·한글 조합 중인 글자(insertCompositionText)는 보지 않는다.
 *   한글을 치다 `*`·공백을 치면 조합이 끝난 뒤 그 글자가 insertText로 오므로 조합이 끝난 글자를 본다.
 * - 명령어 목록·후보가 열려 있는 동안(busy)은 부르지 않는다(`/명령어` 글자를 바꾸지 않게).
 * - 결과가 늦게 와도(다른 스크립트의 변환) 그 사이 커서·글자가 바뀌었으면 바꾸지 않는다.
 * - 여기서 바꿔 쓰며 생긴 input은 보지 않는다.
 * - 지우기: 본문에서 커서 바로 앞이 인라인 서식 요소의 끝일 때 친 Backspace는 deletes인 변환을 부른다(onDelete).
 *
 * @param {AbortSignal} signal
 * @param {() => boolean} busy 명령어 목록·후보가 열려 있는지
 */
export function setupFieldTransforms(signal, busy) {
  /** 마지막으로 시작한 변환의 순번. 그 뒤로 새로 친 글자가 있으면 앞의 것은 버린다 */
  let seq = 0;
  /** 바꿔 쓰는 중인지 (그때 생긴 input은 보지 않는다) */
  let applying = false;

  /** @param {Event} e */
  function onInput(e) {
    const ie = /** @type {InputEvent} */ (e);
    if (applying || ie.inputType !== 'insertText' || ie.isComposing || !ie.data || !isCommandField(e.target)) return;
    const id = ++seq;
    if (busy()) return;
    const spot = readCaret();
    if (!spot) return;
    const transforms = listTransforms(spot.rich).filter((t) => triggeredBy(t, /** @type {string} */ (ie.data)));
    if (!transforms.length) return;
    const ctx = contextOf(spot, /** @type {string} */ (ie.data));
    run(id, spot, ctx, transforms).catch((x) => error('입력 변환 오류', x));
  }

  /**
   * 본문에서 인라인 서식 끝의 커서로 친 Backspace. deletes인 변환을 불러 unwrap 결과면 서식을 벗겨 마크다운 글자로 푼다.
   * 변환은 메시지로 불러 결과가 늦게 오므로 기본 지우기는 그 자리에서 막고, 결과가 없으면 엔진이 서식의 마지막 글자를 지운다(평소 지우기와 같게).
   * 사이트 에디터(Froala)는 keydown에서 지우기를 직접 처리하기도 해(그러면 beforeinput이 오지 않는다) 에디터보다 먼저 keydown(window capture)에서 받는다.
   * keydown이 Backspace로 오지 않는 환경(화상 키보드 등)을 위해 beforeinput(deleteContentBackward)도 받는다
   * @param {Event} e
   */
  function onDelete(e) {
    if (applying || !isCommandField(e.target)) return;
    if (e instanceof KeyboardEvent) {
      if (e.key !== 'Backspace' || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
    } else {
      const ie = /** @type {InputEvent} */ (e);
      if (ie.inputType !== 'deleteContentBackward' || ie.isComposing || e.defaultPrevented) return;
    }
    if (busy()) return;
    const transforms = listTransforms(true).filter((t) => t.deletes);
    if (!transforms.length) return;
    const at = readInlineEnd();
    if (!at) return;
    e.preventDefault();
    e.stopPropagation();
    const id = ++seq;
    /** @type {import('../transforms.js').TransformContext} */
    const ctx = {
      before: plainSpaces(at.before.length > MAX_BEFORE ? at.before.slice(-MAX_BEFORE) : at.before),
      lineStart: at.before.length <= MAX_BEFORE,
      lineEnd: at.lineEnd,
      rich: true,
      data: '',
      block: at.block,
      inputType: 'delete',
      inline: at.inline,
    };
    runDelete(id, at, ctx, transforms).catch((x) => error('입력 변환 오류', x));
  }

  /**
   * @param {number} id @param {import('./text-field.js').InlineEnd} at @param {import('../transforms.js').TransformContext} ctx
   * @param {import('../transforms.js').TransformDef[]} transforms
   */
  async function runDelete(id, at, ctx, transforms) {
    /** @type {{ open: string, close: string } | null} */
    let unwrap = null;
    for (const t of transforms) {
      let raw;
      try {
        raw = await t.transform(ctx);
      } catch (x) {
        error('입력 변환 오류', x);
        continue;
      }
      if (signal.aborted) return;
      const r = readTransformResult(raw, ctx.before.length);
      // 지우기에서는 unwrap만 받는다
      if (r && 'unwrap' in r) {
        unwrap = r.unwrap;
        break;
      }
    }
    // 그 사이 글자를 쳤거나 커서를 옮겼으면 아무것도 하지 않는다
    if (id !== seq || signal.aborted || !at.intact()) return;
    applying = true;
    try {
      if (unwrap) at.unwrap(unwrap.open, unwrap.close);
      else at.removeChar();
    } finally {
      applying = false;
    }
  }

  /**
   * 변환을 차례로 불러 처음 결과를 돌려준 것대로 바꾼다
   * @param {number} id @param {import('./text-field.js').Spot} spot @param {import('../transforms.js').TransformContext} ctx
   * @param {import('../transforms.js').TransformDef[]} transforms
   */
  async function run(id, spot, ctx, transforms) {
    for (const t of transforms) {
      let raw;
      try {
        raw = await t.transform(ctx);
      } catch (x) {
        error('입력 변환 오류', x);
        continue;
      }
      if (id !== seq || signal.aborted) return;
      const r = readTransformResult(raw, ctx.before.length);
      // unwrap은 지우기에서만 받는다
      if (!r || 'unwrap' in r) continue;
      // 그 사이 커서를 옮겼거나 글자를 고쳤으면 바꾸지 않는다
      const now = readCaret();
      if (!now || !now.same(spot) || now.caret !== spot.caret || plainSpaces(spot.text(spot.caret - ctx.before.length, spot.caret) ?? '') !== ctx.before) return;
      // 줄 전체를 바꾸는 것은 줄에 친 문법만 있을 때만
      if ('line' in r && !(spot.lineStart() && spot.lineEnd())) continue;
      apply(spot, r);
      return;
    }
  }

  /**
   * @param {import('./text-field.js').Spot} spot
   * @param {NonNullable<ReturnType<typeof readTransformResult>>} r
   */
  function apply(spot, r) {
    applying = true;
    try {
      if ('line' in r) {
        spot.line(r.line);
        return;
      }
      const start = spot.caret - r.length;
      if ('block' in r) {
        if (spot.rich) spot.block(start, spot.caret, r.block);
      } else if ('exit' in r) {
        // 블록 밖으로 나가기 (본문만. 사이트 에디터가 있으면 실행 취소 한 번에 바꾸기 전으로)
        if (spot.rich) spot.exit(start, spot.caret);
      } else {
        // 실행 취소 한 번에 바꾸기 전 글자(사용자가 친 문법)로 돌아간다
        spot.write(start, spot.caret, r.write);
      }
    } finally {
      applying = false;
    }
  }

  document.addEventListener('input', onInput, { capture: true, signal });
  window.addEventListener('keydown', onDelete, { capture: true, signal });
  window.addEventListener('beforeinput', onDelete, { capture: true, signal });
}

/** 본문(contenteditable)은 친 공백을 nbsp로 두기도 한다. 변환이 공백으로 보게 바꾼다 (한 글자씩이라 길이는 같다) @param {string} s */
const plainSpaces = (s) => s.replace(/ /g, ' ');

/**
 * transform에 넘길 문맥. 댓글창은 같은 줄만, 본문은 텍스트 노드 안만 (어느 쪽이든 뒤의 MAX_BEFORE자까지). nbsp는 공백으로.
 * 본문의 코드 블록(pre) 안이면 pre 안의 지금 줄을 기준으로 before·lineStart·lineEnd를 본다(줄이 `<br>`·`
`으로 나뉜다)
 * @param {import('./text-field.js').Spot} spot @param {string} data
 * @returns {import('../transforms.js').TransformContext}
 */
function contextOf(spot, data) {
  let before = spot.before;
  let lineStart = true;
  let lineEnd;
  const pre = spot.preLine();
  if (pre) {
    ({ before, lineStart, lineEnd } = pre);
  } else if (spot.rich) {
    lineStart = spot.lineStart();
  } else {
    before = before.slice(before.lastIndexOf('\n') + 1);
  }
  if (before.length > MAX_BEFORE) {
    before = before.slice(-MAX_BEFORE);
    lineStart = false;
  }
  return {
    before: plainSpaces(before),
    lineStart,
    lineEnd: lineEnd ?? spot.lineEnd(),
    rich: spot.rich,
    data: plainSpaces(data),
    block: spot.lineKind(),
    inputType: 'insert',
    inline: null,
  };
}
