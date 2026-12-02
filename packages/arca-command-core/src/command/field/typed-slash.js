import { readCaret, isCommandField } from './text-field.js';

/**
 * 입력 필드(본문·댓글창)에서 사용자가 직접 친 `/`를 기억한다. 입력 필드 명령어는 이 `/`로 시작할 때만 동작한다.
 * 본문에 원래 있던 글자, 붙여넣거나 실행 취소로 되살아난 `/명령어` 뒤에 커서를 두는 것만으로는 명령어가 동작하지 않게 하기 위해서다.
 *
 * - 마지막으로 친 `/` 하나만 기억한다. 다른 곳에서 `/`를 새로 치면 그쪽으로 바뀐다.
 * - 같은 텍스트 노드(댓글창은 같은 textarea)의 같은 자리에 그 `/`가 그대로 있는 동안 유효하다.
 *   그 뒤로 이름·인자를 이어 치거나 지우고, 명령어 안에서 커서를 옮겨도 그대로다.
 * - 명령어 목록·후보를 Esc로 닫으면 잊는다(forgetTypedSlash). 그 `/`는 다시 쳐야 명령어가 된다.
 */

/** @typedef {import('./text-field.js').Spot} Spot */

/** @type {{ spot: Spot, start: number } | null} */
let typed = null;

/** 사용자가 친 글자로 보는 입력 (붙여넣기·끌어 놓기·실행 취소·맞춤법 고치기는 아니다) */
const TYPING = new Set(['insertText', 'insertCompositionText']);

/**
 * 입력 필드에서 친 `/`를 지켜본다. startCommands()가 한 번 호출한다.
 * 기능의 input 핸들러(document capture)보다 먼저 적어 두도록 window capture에서 받는다.
 * @param {AbortSignal} signal
 */
export function watchTypedSlash(signal) {
  window.addEventListener(
    'input',
    (e) => {
      if (!isCommandField(e.target) || !TYPING.has(/** @type {InputEvent} */ (e).inputType)) return;
      const spot = readCaret();
      if (spot?.before.endsWith('/')) typed = { spot, start: spot.caret - 1 };
    },
    { capture: true, signal },
  );
  signal.addEventListener('abort', () => (typed = null), { once: true });
}

/**
 * start 자리의 `/`가 사용자가 직접 친 것인지
 * @param {Spot} spot 지금 커서 (readCaret)
 * @param {number} start `/`의 위치
 */
export function isTypedSlash(spot, start) {
  return !!typed && typed.spot.same(spot) && typed.start === start && spot.text(start, start + 1) === '/';
}

/**
 * 이 스크립트가 명령어 글자를 고쳐 쓴 뒤(명령어 목록에서 이름 자동 완성) 그 자리의 `/`를 계속 친 것으로 둔다.
 * 고쳐 쓰면 텍스트 노드가 바뀔 수 있기 때문이다
 * @param {number} start `/`의 위치
 */
export function keepTypedSlash(start) {
  const spot = readCaret();
  if (spot && spot.text(start, start + 1) === '/') typed = { spot, start };
}

/**
 * 명령어를 닫았으니(Esc 등) 그 `/`를 잊는다. 다시 쳐야 명령어가 된다
 * @param {{ spot: Spot, start: number } | null | undefined} cmd 닫은 명령어
 */
export function forgetTypedSlash(cmd) {
  if (cmd && isTypedSlash(cmd.spot, cmd.start)) typed = null;
}
