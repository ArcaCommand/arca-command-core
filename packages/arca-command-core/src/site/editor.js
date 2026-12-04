import { unsafeWindow } from '$';
import { RICH_EDITOR } from './fields.js';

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

/**
 * 엔진이 본문에 HTML을 넣을 때 (startCommands의 insertRich). 지금 선택 영역을 html로 바꾸고 앞뒤로 실행 취소 단계를 남긴다.
 * 브라우저의 execCommand('insertHTML')은 Chrome에서 넣은 요소에 인라인 스타일(font-family: inherit 등)을 덧붙이고,
 * 이 에디터는 Ctrl+Z를 자기 실행 취소 단계로 처리하므로 에디터로 넣는다. 그 칸이 이 에디터가 아니면 false.
 * (Firefox에서는 unsafeWindow의 요소와 이쪽 요소를 ===로 견줄 수 없어 선택자로 본다)
 * removeFirst면 고른 글자를 먼저 지우고 그 상태도 실행 취소 단계로 남긴다. Ctrl+Z 한 번에 고른 글자(명령어)를 치기 전으로,
 * 한 번 더 누르면 고른 글자가 있던 때로 돌아간다. settle(엔진이 커서 자리를 정리)은 넣은 뒤, 마지막 실행 취소 단계 전에 부른다
 * (에디터의 html.insert는 넣는 html의 보이지 않는 글자(\u200B)를 지우므로, 커서를 인라인 요소 밖에 두는 일은 넣은 뒤 엔진이 DOM으로 한다)
 * @param {HTMLElement} field 엔진이 넣으려는 칸 @param {string} html @param {{ removeFirst?: boolean, settle?: () => void }} [opts]
 */
export function replaceSelectionHtml(field, html, { removeFirst = false, settle } = {}) {
  const editor = /** @type {any} */ (unsafeWindow).editorCtx;
  if (!editor?.html?.insert || !field.matches(RICH_EDITOR)) return false;
  editor.undo?.saveStep?.();
  if (removeFirst && editor.selection?.remove) {
    editor.selection.remove();
    editor.undo?.saveStep?.();
  }
  // 커서 표시(write·line 결과의 `<span data-caret></span>`)는 에디터가 빈 span·빈 요소와 함께 지우므로 에디터의 커서 표시로 바꿔 넣는다
  const caret = String(html).includes(CARET_MARK);
  editor.html.insert(caret ? String(html).replace(CARET_MARK, FR_MARKERS) : String(html));
  if (caret) editor.selection?.restore?.();
  dropTrailingBr();
  keepTrailingNbsp();
  settle?.();
  editor.undo?.saveStep?.();
  return true;
}

/**
 * 에디터는 키를 뗄 때(keyup) 줄 끝의 `&nbsp;`를 보통 공백으로 바꾼다(Firefox). 넣은 HTML이 `&nbsp;`로 끝나 커서가 줄 끝에 있으면
 * 공백이 보이지 않게 되어 이어 친 글자가 붙어 버리므로, 넣은 뒤 처음 오는 keyup(에디터가 받은 뒤)에서 커서 앞 공백을 `&nbsp;`로 되돌린다
 */
function keepTrailingNbsp() {
  const ac = new AbortController();
  const fix = () => {
    ac.abort();
    const sel = getSelection();
    const node = sel?.rangeCount && sel.isCollapsed ? sel.focusNode : null;
    if (!node || node.nodeType !== Node.TEXT_NODE) return;
    const text = /** @type {Text} */ (node);
    const at = sel?.focusOffset ?? 0;
    if (at !== text.length || !text.data.endsWith(' ')) return;
    // 커서 뒤에 그 줄의 글자가 더 있으면 공백이 보이므로 그대로 둔다
    let next = text.nextSibling;
    while (next && next.nodeName === 'BR') next = next.nextSibling;
    if (next) return;
    text.replaceData(text.length - 1, 1, ' ');
    const r = document.createRange();
    r.setStart(text, text.length);
    r.collapse(true);
    sel?.removeAllRanges();
    sel?.addRange(r);
  };
  // 에디터는 칸에서 keyup을 받는다. document에서는 그 뒤에 받는다
  document.addEventListener('keyup', fix, { signal: ac.signal });
  setTimeout(() => ac.abort(), 1000);
}

/** 엔진이 write·line 결과의 html에서 받는 커서 표시 (command/transforms.js의 CARET_MARK) */
const CARET_MARK = '<span data-caret></span>';
/** 에디터(Froala)의 커서 표시 (시작·끝). 넣은 뒤 selection.restore()가 이 자리에 커서를 둔다 */
const FR_MARKERS =
  '<span class="fr-marker" data-id="0" data-type="false" style="display: none; line-height: 0;">200b</span>' +
  '<span class="fr-marker" data-id="0" data-type="true" style="display: none; line-height: 0;">200b</span>';

/**
 * 줄 전체를 바꾸면 에디터가 줄 끝에 `<br>`을 덧붙이고, 키를 뗄 때(keyup) 그 앞의 `&nbsp;`를 보통 공백으로 바꾼다.
 * 그러면 공백이 보이지 않게 되어 커서가 넣은 요소(<b> 등) 안 끝으로 들어가므로, 글자가 있는 줄 끝의 `<br>` 하나는 지운다
 * (글자가 있는 줄 끝의 `<br>` 하나는 보이지 않는다. 두 개면 빈 줄이라 둔다)
 */
function dropTrailingBr() {
  const sel = getSelection();
  const at = sel?.rangeCount ? sel.getRangeAt(0).startContainer : null;
  const line = (at?.nodeType === Node.TEXT_NODE ? at.parentElement : /** @type {Element | null} */ (at))?.closest('p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre');
  const last = line?.lastChild;
  if (!line || !last || last.nodeName !== 'BR' || last.previousSibling?.nodeName === 'BR') return;
  if (!line.textContent?.trim()) return;
  last.remove();
}

/**
 * 엔진이 본문 DOM을 직접 고칠 때 (startCommands의 editRich. 입력 변환의 exit·unwrap). 앞뒤로 에디터의 실행 취소 단계를 남겨,
 * Ctrl+Z 한 번에 고치기 전으로 돌아가게 한다. 그 칸이 이 에디터가 아니면 edit를 부르지 않고 false
 * @param {HTMLElement} field @param {() => void} edit
 */
export function editInUndo(field, edit) {
  const editor = /** @type {any} */ (unsafeWindow).editorCtx;
  if (!editor?.undo?.saveStep || !field.matches(RICH_EDITOR)) return false;
  editor.undo.saveStep();
  edit();
  editor.undo.saveStep();
  return true;
}

/** 실행 취소 단계를 남긴다 (본문 DOM을 직접 고치기 전후에) */
export function saveUndo() {
  /** @type {any} */ (unsafeWindow).editorCtx?.undo?.saveStep?.();
}
