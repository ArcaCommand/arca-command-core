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
