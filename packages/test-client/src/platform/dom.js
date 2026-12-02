/** 포커스가 있는 요소. Shadow DOM 안(다른 확장·이 스크립트의 팝업)까지 따라 들어간다 */
export function deepActiveElement() {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

/**
 * 키 입력 등이 사용자가 글자를 치는 곳(입력 필드·에디터 등)에서 일어났는지.
 * Shadow DOM 안(다른 확장·이 스크립트의 팝업)의 입력 필드도 본다
 * @param {Event} e
 */
export function isTypingTarget(e) {
  const el = e.composedPath()[0];
  if (!(el instanceof Element)) return false;
  if (el.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return true;
  return el instanceof HTMLElement && el.isContentEditable;
}

/** 밖으로 새지 않게 막는 키 이벤트 */
const KEY_EVENTS = ['keydown', 'keyup', 'keypress'];

/**
 * Shadow DOM 호스트 안의 키 이벤트가 사이트·다른 확장의 단축키 핸들러에 닿지 않게 하고,
 * 안에서 처리할 keydown은 onKeyDown으로 넘긴다.
 *
 * Shadow DOM 안의 입력 필드에서 일어난 이벤트는 밖에서 보면 target이 호스트(div)로 바뀌어 보인다(리타게팅).
 * 그래서 `e.target.closest('input, textarea, [contenteditable]')`로 입력 중인지 보는 단축키가
 * 타자를 단축키로 받아 실행해 버린다.
 *
 * 호스트에서 전파를 끊으면 버블 단계 핸들러만 막히고, document에 capture로 붙은 핸들러는 이벤트가 안으로 들어가기 전에 받는다.
 * capture 단계는 항상 window → document 순서이므로, window capture에서 끊으면 붙인 순서와 상관없이 document의 핸들러보다 먼저다.
 * 다만 이렇게 끊으면 이벤트가 안쪽 요소까지 내려가지 않으므로, 안에서 처리할 keydown은 여기서 onKeyDown으로 직접 호출한다.
 * 글자 입력(기본 동작)은 그대로 일어난다.
 *
 * @param {HTMLElement} host
 * @param {(e: KeyboardEvent) => void} [onKeyDown] 호스트 안에서 눌린 keydown. 안쪽 요소의 keydown 핸들러 대신 쓴다
 * @returns {() => void} 핸들러를 뗀다
 */
export function stopKeyLeaks(host, onKeyDown) {
  const ac = new AbortController();
  for (const type of KEY_EVENTS) {
    window.addEventListener(
      type,
      (e) => {
        if (!e.composedPath().includes(host)) return;
        // 이 스크립트의 다른 window 핸들러는 계속 받도록 stopImmediatePropagation이 아니라 stopPropagation을 쓴다
        e.stopPropagation();
        if (type === 'keydown') onKeyDown?.(/** @type {KeyboardEvent} */ (e));
      },
      { capture: true, signal: ac.signal },
    );
  }
  return () => ac.abort();
}
