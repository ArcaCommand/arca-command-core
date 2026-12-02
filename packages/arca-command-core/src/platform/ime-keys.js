import { log } from './log.js';

/** IME 조합을 끝내며 눌린 키가 조합 확정 뒤 한 번 더 들어오는 경우를 걸러 내는 시간 */
const ECHO_MS = 300;

/**
 * 키 입력을 처리하되, IME(한글) 조합 중에 눌린 키는 조합이 끝난 뒤로 미룬다.
 *
 * 조합 중의 keydown은 e.key가 'Process'(keyCode 229)로 와서 어떤 키인지 e.code로만 알 수 있고,
 * 이때 처리하면 아직 확정되지 않은 글자를 기준으로 동작하게 된다. 그래서
 *   1. 조합 중 keydown: 처리할 키면 기본 동작만 막고 기억해 둔다
 *   2. compositionend 직후: 기억한 키를 처리한다
 *   3. 환경에 따라 같은 키의 keydown이 조합 확정 뒤 한 번 더 오면, 그 키는 먹는다
 *
 * @param {object} opts
 * @param {(key: string, shift: boolean) => boolean} opts.handle 키를 처리했으면 true
 * @param {(key: string) => boolean} opts.willHandle 조합 중에 눌린 키를 미뤄서 처리할지
 * @param {() => void} [opts.beforeDeferred] 미룬 키를 처리하기 직전 (확정된 글자로 상태를 다시 맞출 때)
 */
export function createKeyRouter({ handle, willHandle, beforeDeferred }) {
  let pending = null;
  let timer = 0;
  let echo = null;

  function runPending() {
    clearTimeout(timer);
    const p = pending;
    pending = null;
    if (!p) return;
    beforeDeferred?.();
    const handled = handle(p.key, p.shift);
    log(`조합 뒤 키 처리: ${p.key} → ${handled}`);
    if (handled) echo = { key: p.key, until: Date.now() + ECHO_MS };
  }

  return {
    /** keydown에서 호출한다. 이벤트를 처리(소비)했으면 true */
    onKeyDown(e) {
      const composing = e.isComposing || e.keyCode === 229;
      let key = composing ? e.code : e.key;
      if (key === 'NumpadEnter') key = 'Enter';

      const consume = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
        return true;
      };

      if (!composing && echo && echo.key === key && Date.now() < echo.until) {
        echo = null;
        return consume();
      }
      echo = null;

      if (composing) {
        if (!willHandle(key)) return false;
        pending = { key, shift: e.shiftKey };
        log(`조합 중 키 보류: ${key}`);
        return consume();
      }
      // 조합 확정 처리보다 같은 키가 먼저 다시 왔다면 지금 처리한다
      if (pending) {
        pending = null;
        clearTimeout(timer);
        beforeDeferred?.();
      }
      return handle(key, e.shiftKey) ? consume() : false;
    },
    /** compositionend에서 호출한다 */
    onCompositionEnd() {
      if (pending) timer = setTimeout(runPending, 0);
    },
  };
}
