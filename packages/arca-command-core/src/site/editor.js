import { unsafeWindow } from '$';

/**
 * 글쓰기 에디터(Froala). 사이트가 `window.editorCtx`에 둔다. 이미지 업로드(upload.js)와,
 * 다른 스크립트가 호출하는 본문 넣기·실행 취소 단계(host.js의 insertHtml·saveUndo)가 쓴다.
 */

/** @returns {any} */
export function getEditor() {
  const editor = /** @type {any} */ (unsafeWindow).editorCtx;
  if (!editor?.opts?.imageUploadURL || !editor.html?.insert) throw new Error('글쓰기 에디터를 찾지 못했습니다');
  return editor;
}

/**
 * 지금 선택 영역(커서) 자리에 HTML을 넣고, 앞뒤로 실행 취소 단계를 남긴다.
 * 이미지를 고르고 있으면(이미지 편집 상태) 먼저 빠져나오되 커서 자리는 그대로 둔다
 * @param {string} html
 */
export function insertHtml(html) {
  const editor = getEditor();
  const sel = getSelection();
  const range = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
  editor.image?.exitEdit?.(true);
  if (range && sel) {
    sel.removeAllRanges();
    sel.addRange(range);
  }
  editor.undo?.saveStep?.();
  editor.html.insert(String(html));
  editor.undo?.saveStep?.();
}

/** 실행 취소 단계를 남긴다 (본문 DOM을 직접 고치기 전후에) */
export function saveUndo() {
  /** @type {any} */ (unsafeWindow).editorCtx?.undo?.saveStep?.();
}
