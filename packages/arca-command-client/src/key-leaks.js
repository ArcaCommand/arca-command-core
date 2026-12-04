/**
 * 화면의 키 격리 (공개 프로토콜). 아카커맨드의 팔레트·피커·설정 화면과, 기능이 띄우는 화면(대화상자 등)이
 * 같은 방법으로 키를 막게 여기 한 곳에 둔다. `arca-command-client`와 `arca-command-client/theme`에서 가져온다.
 *
 * ```js
 * host.setAttribute(client.hostAttribute, 'my-dialog');
 * const root = host.attachShadow({ mode: 'open' });
 * const release = stopKeyLeaks(host, (e) => {
 *   const target = e.composedPath()[0]; // 안쪽 요소에 keydown 핸들러를 달지 않고 여기서 대상을 구분한다
 *   if (e.key === 'Escape') close();
 * });
 * // 닫을 때 release()
 * ```
 */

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
 * 글자 입력(기본 동작)은 그대로 일어난다. 버튼의 Enter·Space는 Firefox가 기본 동작을 하지 않으므로 onKeyDown에서 click()한다.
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
