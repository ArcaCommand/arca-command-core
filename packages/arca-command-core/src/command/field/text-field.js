import { deepActiveElement } from '../../platform/dom.js';
import { getConfig } from '../config.js';
import { CARET_MARK } from '../transforms.js';
import { preLine, trimBlockEnd, isEmptyBlock, lineAfter } from './block-line.js';

/**
 * 명령어를 그 자리에서 바로 실행하는 입력 필드를 다룬다. 어느 칸인지는 startCommands()의 richFields·plainFields로 받는다.
 *
 * 두 종류는 구조가 다르다.
 * - rich 칸(contenteditable, 예: 글쓰기 본문): 위치는 커서가 있는 텍스트 노드 안의 글자 위치다.
 * - plain 칸(textarea, 예: 댓글창): 위치는 value 안의 글자 위치다.
 * 기능은 둘을 구분하지 않고 readCaret()이 돌려주는 Spot으로 글자를 읽고 바꾼다.
 */

const richSelector = () => getConfig().richFields.join(', ');
const plainSelector = () => getConfig().plainFields.join(', ');

/** 명령어를 바로 실행하는 입력 필드인지 */
export function isCommandField(el) {
  const selector = [...getConfig().richFields, ...getConfig().plainFields].join(', ');
  return !!selector && el instanceof Element && !!el.closest(selector);
}

/**
 * 커서 위치. 글자를 바꾸면 위치가 어긋날 수 있으므로 쓰기 전에 text()로 그 자리 글자를 다시 확인한다.
 * @typedef {object} Spot
 * @property {HTMLElement} field   입력 필드 (포커스를 돌려줄 요소)
 * @property {Node} node           글자가 들어 있는 노드 (본문은 텍스트 노드, 댓글창은 textarea)
 * @property {string} before       커서 앞 글자 (본문은 커서가 있는 텍스트 노드 안만)
 * @property {number} caret        커서 위치 (before.length)
 * @property {(other: Spot | null) => boolean} same  같은 텍스트 노드·입력 필드인지
 * @property {(start: number, end: number) => string | null} text  지금 그 범위의 글자. 노드가 사라졌으면 null
 * @property {(start: number, end: number) => DOMRect} rect        그 범위의 화면 위치
 * @property {boolean} rich        HTML을 넣을 수 있는 칸인지 (rich 칸은 true, plain 칸은 false)
 * @property {(start: number, end: number, text: string) => void} replace  범위를 바꾼다 (실행 취소 가능)
 * @property {(start: number, end: number, content: string | { html: string, text: string }, opts?: { removeFirst?: boolean }) => void} write
 *   명령어·입력 변환의 결과(write)로 범위를 바꾼다 (실행 취소 가능). 문자열은 글자, { html, text }는 HTML을 넣을 수 있는 칸(본문)에 html을, 아닌 칸(댓글창)에 text를.
 *   본문은 사이트 에디터가 있으면(config의 insertRich) 그것으로 넣는다(글자도 HTML로 바꿔서).
 *   html 안의 `<span data-caret></span>` 자리에 커서를 두고, 없으면 넣은 것 뒤에 둔다. html이 인라인 요소(<strong> 등)로 끝나면
 *   이어 친 글자가 그 요소 밖에 들어가게 한다 (caretOutsideInline)
 *   removeFirst면 범위를 먼저 지운 상태도 실행 취소 단계로 남긴다 (Ctrl+Z 한 번에 명령어를 치기 전으로)
 * @property {(start: number, end: number) => void} remove  범위를 지우고 커서를 그 자리에 둔다 (실행 취소 가능).
 *   본문에서 그 줄이 비면 에디터가 빈 줄에 두는 `<br>`을 되살려 이어 쓰거나 붙여넣을 수 있게 한다
 * @property {(text: string) => void} insert  지금 커서 자리에 넣는다
 * @property {(pos: number) => void} setCaret 포커스를 돌려주고 커서를 옮긴다
 * @property {() => boolean} lineStart  before가 줄 처음부터인지 (본문은 텍스트 노드 앞에 그 줄의 다른 내용이 없는지, 댓글창은 늘 true)
 * @property {() => boolean} lineEnd    커서 뒤에 그 줄의 내용이 없는지
 * @property {(content: { html: string, text: string }) => void} line
 *   커서가 있는 줄 전체를 바꾼다 (실행 취소 가능). 본문은 html(블록 요소도 된다)로, 댓글창은 text로.
 *   본문은 html 안의 `<span data-caret></span>` 자리에 커서를 두고, 바꾼 블록이 칸의 마지막이면 뒤에 빈 줄을 둔다
 * @property {(start: number, end: number, kind: string) => void} block
 *   범위를 지우고 그 줄을 kind 모양(p·h1~h6·blockquote·pre·ul·ol)으로 바꾼다 (실행 취소 가능). 본문만, 댓글창에서는 아무것도 하지 않는다
 * @property {() => string | null} lineKind  커서가 든 줄 요소의 태그 (소문자. p·div·li·h1~h6·blockquote·pre·summary). 줄 요소가 없거나 댓글창이면 null
 * @property {() => ReturnType<typeof preLine> | null} preLine  커서가 코드 블록(pre) 안이면 그 안에서 커서가 든 줄. 아니면 null
 * @property {(start: number, end: number) => void} exit
 *   범위를 지우고 커서가 든 블록(pre, 목록 항목이면 그 목록, 그 밖의 줄은 그 줄) 바로 뒤의 빈 줄로 커서를 옮긴다 (exitBlock). 본문만
 */

/** 줄(블록)로 보는 요소 */
const BLOCK_SELECTOR = 'p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre, summary';

/** 지금 커서가 있는 명령어 입력 필드의 위치. 선택 영역이 있거나 칸 밖이면 null @returns {Spot | null} */
export function readCaret() {
  const active = deepActiveElement();
  const plain = plainSelector();
  if (plain && active instanceof HTMLTextAreaElement && active.matches(plain)) {
    if (active.selectionStart !== active.selectionEnd) return null;
    return textareaSpot(active);
  }
  const rich = richSelector();
  if (!rich) return null;
  const sel = getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed) return null;
  const node = sel.focusNode;
  if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  const editor = node.parentElement?.closest(rich);
  if (!editor) return null;
  return richSpot(/** @type {HTMLElement} */ (editor), /** @type {Text} */ (node), sel.focusOffset);
}

/** @returns {Spot} */
function richSpot(editor, node, offset) {
  const range = (start, end) => {
    const r = document.createRange();
    r.setStart(node, start);
    r.setEnd(node, end);
    return r;
  };
  const select = (start, end) => {
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range(start, end));
  };
  return {
    field: editor,
    rich: true,
    before: node.data.slice(0, offset),
    caret: offset,
    node,
    same: (o) => !!o && o.node === node,
    text: (start, end) => (node.isConnected && end <= node.length ? node.data.slice(start, end) : null),
    rect: (start, end) => range(start, end).getBoundingClientRect(),
    replace(start, end, text) {
      editor.focus();
      select(start, end);
      insertText(editor, text);
    },
    write(start, end, content, { removeFirst = false } = {}) {
      editor.focus();
      select(start, end);
      if (typeof content !== 'string') {
        const html = content.html;
        const tag = html.includes(CARET_MARK) ? null : trailingInlineTag(html);
        insertHtml(editor, html, removeFirst, () => {
          if (!placeCaretMark(editor) && tag) caretOutsideInline(editor, tag);
        });
        return;
      }
      if (getConfig().insertRich?.(editor, textHtml(content), { removeFirst })) return;
      if (removeFirst) insertText(editor, '');
      insertText(editor, content);
    },
    remove(start, end) {
      editor.focus();
      const block = node.parentElement;
      select(start, end);
      insertText(editor, '');
      // 명령어만 있던 줄을 지우면 브라우저가 커서를 다음 줄 첫머리로 옮기고 줄은 `<p></p>`로 비어 남는다.
      // 그 줄에 이어 쓰거나 붙여넣을 수 없으므로 `<br>`을 되살리고 그 앞에 커서를 둔다
      const r = document.createRange();
      if (block && block !== editor && block.isConnected && !block.textContent && !block.querySelector('img, br')) {
        const br = document.createElement('br');
        block.append(br);
        r.setStartBefore(br);
      } else if (node.isConnected) {
        r.setStart(node, Math.min(start, node.length));
      } else {
        return;
      }
      r.collapse(true);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    },
    insert(text) {
      editor.focus();
      insertText(editor, text);
    },
    setCaret(pos) {
      editor.focus();
      if (node.isConnected && pos <= node.length) select(pos, pos);
    },
    lineStart() {
      const line = lineOf(editor, node);
      const r = document.createRange();
      r.setStart(line, 0);
      r.setEnd(node, 0);
      const frag = r.cloneContents();
      return !frag.textContent && !frag.querySelector('img, br, hr, iframe, video');
    },
    lineEnd() {
      const line = lineOf(editor, node);
      const r = document.createRange();
      r.setStart(node, offset);
      r.setEnd(line, line.childNodes.length);
      const frag = r.cloneContents();
      return !frag.textContent && !frag.querySelector('img, hr, iframe, video');
    },
    line({ html }) {
      const line = lineOf(editor, node);
      editor.focus();
      const r = document.createRange();
      if (line === editor) r.selectNode(node);
      else r.selectNodeContents(line);
      getSelection()?.removeAllRanges();
      getSelection()?.addRange(r);
      insertHtml(editor, html);
      const sel = getSelection();
      const saved = sel?.focusNode ? { node: sel.focusNode, offset: sel.focusOffset } : null;
      unwrapLine(editor);
      if (!placeCaretMark(editor) && saved?.node.isConnected) {
        // 줄을 벗기며 옮긴 노드 안의 커서는 브라우저가 놓치므로 되돌린다
        const r = document.createRange();
        r.setStart(saved.node, saved.offset);
        r.collapse(true);
        sel?.removeAllRanges();
        sel?.addRange(r);
      }
      keepLineAfter(editor);
    },
    block(start, end, kind) {
      // 줄은 지우기 전에 잡는다. 지우면 글자 노드(브라우저가 둔 span 등)가 사라질 수 있다
      const line = lineOf(editor, node);
      editor.focus();
      select(start, end);
      insertText(editor, '');
      if (line !== editor && line.isConnected) {
        // 줄이 비면 브라우저가 줄을 없애거나 커서를 윗줄로 옮긴다. 에디터처럼 `<br>`을 두고 커서를 그 줄에 둔다
        if (!line.textContent && !line.querySelector('img, br')) line.append(document.createElement('br'));
        const sel = getSelection();
        if (!sel?.focusNode || !line.contains(sel.focusNode)) {
          const r = document.createRange();
          if (node.isConnected && line.contains(node)) r.setStart(node, Math.min(start, node.length));
          else r.setStart(line, 0);
          r.collapse(true);
          sel?.removeAllRanges();
          sel?.addRange(r);
        }
      }
      formatBlock(editor, line, kind);
    },
    lineKind() {
      const line = lineOf(editor, node);
      return line === editor ? null : line.tagName.toLowerCase();
    },
    preLine() {
      const line = lineOf(editor, node);
      return line.tagName === 'PRE' ? preLine(line, node, offset) : null;
    },
    exit(start, end) {
      exitBlock(editor, node, start, end);
    },
  };
}

/**
 * 입력 변환의 exit 결과: 범위(커서 앞 글자)를 지우고 커서가 든 블록 바로 뒤의 빈 줄로 커서를 옮긴다. 줄 요소 밖(칸 바로 아래 글자)이면 아무것도 하지 않는다.
 * - 나갈 블록: 코드 블록(pre)이면 pre, 목록 항목(li)이면 그 목록, 그 밖의 줄은 그 줄
 * - 지운 뒤 그 줄이 비면 줄도 없앤다: pre는 그 줄 앞(첫 줄이면 뒤)의 줄바꿈까지 지우고 끝의 빈 줄을 정리하며, 목록 항목은 항목을 지운다.
 *   나갈 블록이 통째로 비면 블록을 지운다(빈 코드 블록·빈 목록을 글에 남기지 않는다. 이 빈 줄은 블록이 있던 자리가 된다)
 * - 블록 바로 뒤에 빈 줄이 있으면 그 줄을 쓰고, 없으면 `<p><br></p>`를 둔다
 * - 사이트 에디터가 있으면(config의 editRich) 앞뒤로 에디터의 실행 취소 단계를 남겨 실행 취소 한 번에 바꾸기 전(친 글자가 있던 때)으로 돌아간다.
 *   없으면 글자 지우기는 execCommand로(실행 취소 가능), 빈 줄을 두는 것은 DOM으로 한다
 * @param {HTMLElement} editor @param {Text} node @param {number} start @param {number} end
 */
function exitBlock(editor, node, start, end) {
  const line = lineOf(editor, node);
  if (line === editor) return;
  const edit = () => {
    const pre = line.tagName === 'PRE' ? line : null;
    const r = document.createRange();
    r.setStart(node, start);
    r.setEnd(node, end);
    if (pre) {
      // 지우면 줄이 비는 경우: 그 줄을 나누는 줄바꿈까지 지운다
      const at = preLine(pre, node, end);
      const left = preLine(pre, node, start);
      if (left.lineStart && at.lineEnd) {
        if (left.breakBefore) r.setStart(left.breakBefore.node, left.breakBefore.offset);
        else if (at.breakAfter) r.setEnd(at.breakAfter.node, at.breakAfter.offset);
      }
    }
    editor.focus();
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(r);
    if (!r.collapsed) insertText(editor, '');
    /** @type {Element} */
    let block = line;
    if (pre) {
      trimBlockEnd(pre);
    } else if (line.tagName === 'LI') {
      const list = /** @type {Element} */ (line.parentElement);
      if (isEmptyBlock(line) && line.isConnected) line.remove();
      block = list;
    }
    if (!block.isConnected) return;
    // 목록은 항목이 하나도 없어야 빈 것으로 본다
    const empty = block.matches('ul, ol') ? !block.querySelector('li') : isEmptyBlock(block);
    const next = lineAfter(block, empty);
    const c = document.createRange();
    c.setStart(next, 0);
    c.collapse(true);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(c);
  };
  if (getConfig().editRich?.(editor, edit)) return;
  edit();
}

/** 줄(p·div) 안에 들어가면 안 되는 블록 */
const BLOCK_CONTENT = 'details, table, blockquote, ul, ol, pre, h1, h2, h3, h4, h5, h6, hr, div';

/** 커서(또는 커서 표시)가 든 칸의 맨 위 요소 @param {HTMLElement} editor @returns {Element | null} */
function topOfCaret(editor) {
  /** @type {Node | null} */
  let top = editor.querySelector('[data-caret]') ?? getSelection()?.focusNode ?? null;
  while (top && top.parentNode !== editor) top = top.parentNode;
  return top?.nodeType === Node.ELEMENT_NODE ? /** @type {Element} */ (top) : null;
}

/**
 * line으로 넣은 블록(예: <details>)이 줄 요소(p·div) 안에 들어갔으면(브라우저가 div 줄을 쪼개지 않고 그 안에 넣는다) 줄을 벗긴다
 * @param {HTMLElement} editor
 */
function unwrapLine(editor) {
  const top = topOfCaret(editor);
  if (!top?.matches('p, div')) return;
  const kids = [...top.childNodes].filter((n) => !(n.nodeName === 'BR' || (n.nodeType === Node.TEXT_NODE && !n.textContent?.trim())));
  if (kids.length !== 1 || kids[0].nodeType !== Node.ELEMENT_NODE || !(/** @type {Element} */ (kids[0])).matches(BLOCK_CONTENT)) return;
  top.replaceWith(kids[0]);
}

/**
 * line으로 넣은 html의 커서 표시(`[data-caret]`) 자리에 커서를 두고 표시를 지운다. 표시가 든 요소가 비면 커서를 둘 수 있게 `<br>`을 둔다.
 * 표시가 없으면(사이트 에디터가 넣어 커서를 둔 뒤) false
 * @param {HTMLElement} editor
 */
function placeCaretMark(editor) {
  const mark = editor.querySelector('[data-caret]');
  if (!mark) return false;
  const parent = /** @type {Node} */ (mark.parentNode);
  const r = document.createRange();
  r.setStartBefore(mark);
  mark.remove();
  if (!parent.firstChild) {
    parent.appendChild(document.createElement('br'));
    r.setStart(parent, 0);
  }
  r.collapse(true);
  getSelection()?.removeAllRanges();
  getSelection()?.addRange(r);
  return true;
}

/**
 * 커서가 든 칸의 맨 위 블록이 줄(p 등)이 아니고(예: <details>) 뒤에 커서를 둘 줄이 없으면 빈 줄을 둔다. 그 블록 밖으로 나가 이어 쓸 수 있게.
 * 뒤에 빈 줄 요소만 있고 `<br>`이 없으면(커서가 들어가지 못한다) `<br>`을 넣는다
 * @param {HTMLElement} editor
 */
function keepLineAfter(editor) {
  const top = topOfCaret(editor);
  if (!top || top.matches('p, div, h1, h2, h3, h4, h5, h6, pre')) return;
  const next = top.nextSibling;
  if (next?.nodeType === Node.ELEMENT_NODE && /** @type {Element} */ (next).matches('p, div')) {
    if (!next.textContent && !(/** @type {Element} */ (next)).querySelector('br, img')) next.appendChild(document.createElement('br'));
    return;
  }
  if (next) return;
  const p = document.createElement('p');
  p.appendChild(document.createElement('br'));
  editor.appendChild(p);
}

/**
 * 접기(<details>)의 제목(<summary>) 안에서 Enter·↓를 쳤으면 커서를 내용 첫 줄로 옮긴다. 처리했으면 true.
 * 브라우저는 제목에서 Enter를 치면 접기·제목을 하나 더 만들거나(Chrome) 제목 안에서 줄을 바꾸고(Firefox), Firefox는 ↓도 제목에 머문다.
 * 내용이 없으면 빈 줄을 만들고, 접혀 있으면 편다
 */
export function leaveSummary() {
  const rich = richSelector();
  const sel = getSelection();
  if (!rich || !sel?.rangeCount || !sel.isCollapsed || !sel.focusNode) return false;
  const at = sel.focusNode.nodeType === Node.ELEMENT_NODE ? /** @type {Element} */ (sel.focusNode) : sel.focusNode.parentElement;
  const summary = at?.closest('summary');
  const details = summary?.parentElement;
  if (!summary || details?.tagName !== 'DETAILS' || !details.closest(rich)) return false;
  let body = summary.nextElementSibling;
  if (!body) {
    body = document.createElement('p');
    body.appendChild(document.createElement('br'));
    details.appendChild(body);
  }
  /** @type {HTMLDetailsElement} */ (details).open = true;
  const r = document.createRange();
  r.setStart(body, 0);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
  return true;
}

/**
 * 접기 내용의 마지막 줄에서 ↓를 쳤을 때 브라우저가 커서를 옮기지 않으면(Firefox는 접기 밖으로 나가지 못한다) 접기 뒤 줄로 옮긴다.
 * keydown에서 부르고 기본 동작은 막지 않는다. 브라우저가 옮겼으면(Chrome) 아무것도 하지 않는다. 접기 뒤에 줄이 없으면 빈 줄을 만든다
 */
export function leaveDetailsAfterDown() {
  const rich = richSelector();
  const sel = getSelection();
  if (!rich || !sel?.rangeCount || !sel.isCollapsed || !sel.focusNode) return;
  const node = sel.focusNode;
  const offset = sel.focusOffset;
  const at = node.nodeType === Node.ELEMENT_NODE ? /** @type {Element} */ (node) : node.parentElement;
  const details = at?.closest('details');
  if (!details || at?.closest('summary') || !details.closest(rich)) return;
  // 접기의 마지막 블록 안일 때만 (그 위 줄에서는 브라우저가 접기 안에서 옮긴다)
  const last = details.lastElementChild;
  if (!last || !last.contains(node)) return;
  setTimeout(() => {
    const now = getSelection();
    if (!now || now.focusNode !== node || now.focusOffset !== offset || !details.isConnected) return;
    let next = details.nextSibling;
    if (!next) {
      next = document.createElement('p');
      next.appendChild(document.createElement('br'));
      details.after(next);
    }
    const r = document.createRange();
    r.setStart(next, 0);
    r.collapse(true);
    now.removeAllRanges();
    now.addRange(r);
  }, 0);
}

/** 커서가 접기 제목 안에 있는지 (leaveSummary가 처리할지) */
export function inSummary() {
  const sel = getSelection();
  const n = sel?.isCollapsed ? sel.focusNode : null;
  const at = n?.nodeType === Node.ELEMENT_NODE ? /** @type {Element} */ (n) : n?.parentElement;
  const rich = richSelector();
  return !!rich && !!at?.closest('summary')?.closest(rich);
}

/** 텍스트 노드가 든 줄(블록). 없으면 에디터 @param {HTMLElement} editor @param {Node} node @returns {HTMLElement} */
function lineOf(editor, node) {
  const line = node.parentElement?.closest(BLOCK_SELECTOR);
  return line && editor.contains(line) && line !== editor ? /** @type {HTMLElement} */ (line) : editor;
}

/**
 * 지금 커서가 있는 줄을 kind 모양으로 바꾼다. 실행 취소가 되도록 execCommand를 쓴다
 * @param {HTMLElement} editor @param {HTMLElement | null} line 커서가 있는 줄 (대체 경로에서 쓴다) @param {string} kind
 */
function formatBlock(editor, line, kind) {
  const ok =
    kind === 'ul' ? document.execCommand('insertUnorderedList')
    : kind === 'ol' ? document.execCommand('insertOrderedList')
    : document.execCommand('formatBlock', false, `<${kind}>`);
  if (ok || !line || line === editor) return;
  // execCommand가 막힌 환경을 위한 대체 경로: 줄 요소를 바꿔 끼운다
  const next = document.createElement(kind === 'ul' || kind === 'ol' ? 'li' : kind);
  next.append(...line.childNodes);
  const outer = kind === 'ul' || kind === 'ol' ? document.createElement(kind) : next;
  if (outer !== next) outer.append(next);
  line.replaceWith(outer);
  const r = document.createRange();
  r.selectNodeContents(next);
  r.collapse(true);
  getSelection()?.removeAllRanges();
  getSelection()?.addRange(r);
  editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'formatBlock' }));
}

/** @param {HTMLTextAreaElement} ta @returns {Spot} */
function textareaSpot(ta) {
  const caret = ta.selectionStart;
  return {
    field: ta,
    rich: false,
    before: ta.value.slice(0, caret),
    caret,
    node: ta,
    same: (o) => !!o && o.node === ta,
    text: (start, end) => (ta.isConnected && end <= ta.value.length ? ta.value.slice(start, end) : null),
    rect: (start, end) => textareaRect(ta, start, end),
    replace(start, end, text) {
      ta.focus();
      ta.setSelectionRange(start, end);
      insertText(ta, text);
    },
    write(start, end, content, { removeFirst = false } = {}) {
      ta.focus();
      ta.setSelectionRange(start, end);
      if (removeFirst) insertText(ta, '');
      insertText(ta, typeof content === 'string' ? content : content.text);
    },
    remove(start, end) {
      ta.focus();
      ta.setSelectionRange(start, end);
      insertText(ta, '');
    },
    insert(text) {
      ta.focus();
      insertText(ta, text);
    },
    setCaret(pos) {
      ta.focus();
      ta.setSelectionRange(pos, pos);
    },
    lineStart: () => true,
    lineEnd: () => {
      const v = ta.value;
      const i = v.indexOf('\n', caret);
      return (i < 0 ? v.slice(caret) : v.slice(caret, i)) === '';
    },
    line({ text }) {
      const v = ta.value;
      const start = v.lastIndexOf('\n', caret - 1) + 1;
      const i = v.indexOf('\n', caret);
      ta.focus();
      ta.setSelectionRange(start, i < 0 ? v.length : i);
      insertText(ta, text);
    },
    block() {},
    lineKind: () => null,
    preLine: () => null,
    exit() {},
  };
}

/** 지금 선택 영역을 text로 바꾼다. 실행 취소(Ctrl+Z)와 사이트의 입력 처리가 유지되도록 insertText를 쓴다 */
function insertText(field, text) {
  if (document.execCommand('insertText', false, text)) return;
  // execCommand가 막힌 환경을 위한 대체 경로
  if (field instanceof HTMLTextAreaElement) {
    field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end');
  } else {
    const sel = getSelection();
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
}

/**
 * 본문(contenteditable)의 지금 선택 영역을 html로 바꾼다. 사이트 에디터가 넣어 주면(config의 insertRich) 그것으로,
 * 아니면 실행 취소가 되도록 insertHTML을 쓴다 (Chrome은 넣은 요소에 인라인 스타일을 덧붙이기도 한다)
 * settle은 넣은 뒤 커서 자리를 정리한다 (사이트 에디터는 마지막 실행 취소 단계를 남기기 전에 부른다)
 * @param {HTMLElement} editor @param {string} html @param {boolean} [removeFirst] @param {() => void} [settle]
 */
function insertHtml(editor, html, removeFirst = false, settle = () => {}) {
  if (getConfig().insertRich?.(editor, html, { removeFirst, settle })) return;
  // 먼저 지우면 브라우저의 실행 취소 단계도 지운 상태에 하나 남는다
  if (removeFirst) document.execCommand('insertText', false, '');
  if (document.execCommand('insertHTML', false, html)) {
    settle();
    return;
  }
  // execCommand가 막힌 환경을 위한 대체 경로
  const sel = getSelection();
  const range = sel.getRangeAt(0);
  range.deleteContents();
  const frag = range.createContextualFragment(html);
  const last = frag.lastChild;
  range.insertNode(frag);
  if (last) range.setStartAfter(last);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
  settle();
  editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertHTML' }));
}

/** 커서를 인라인 요소 밖에 두려고 넣는 보이지 않는 글자 */
export const ZWSP = '\u200B';

/** 인라인 요소로 보지 않는 것 (줄·블록, 글자를 담지 않는 요소) */
const NOT_INLINE = new Set([
  'P', 'DIV', 'LI', 'UL', 'OL', 'DL', 'DT', 'DD', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'HR', 'ADDRESS', 'CENTER',
  'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION', 'DETAILS', 'SUMMARY', 'FIGURE', 'FIGCAPTION',
  'SECTION', 'ARTICLE', 'ASIDE', 'HEADER', 'FOOTER', 'NAV', 'MAIN', 'FORM', 'FIELDSET',
  'BR', 'IMG', 'INPUT', 'WBR', 'IFRAME', 'VIDEO', 'AUDIO', 'CANVAS', 'svg', 'SVG',
]);

/** @param {Node} n */
const isInline = (n) => n.nodeType === Node.ELEMENT_NODE && !NOT_INLINE.has(/** @type {Element} */ (n).tagName.toUpperCase());

/**
 * html이 인라인 요소(<strong>·<em>·<code>·<a> 등)로 끝나면 그 마지막 닫는 태그 이름(대문자). 아니면 null
 * @param {string} html
 */
export function trailingInlineTag(html) {
  const m = /<\/([a-z][a-z0-9-]*)\s*>\s*$/i.exec(html);
  if (!m) return null;
  const tag = m[1].toUpperCase();
  return NOT_INLINE.has(tag) ? null : tag;
}

/** el 안에서 offset 뒤로 글자를 담은 것이 없는지 (빈 텍스트 노드만 있는지) @param {Node} el @param {number} offset */
const endsAt = (el, offset) => [...el.childNodes].slice(offset).every((n) => n.nodeType === Node.TEXT_NODE && !n.textContent);

/** @param {Node} n */
const indexOf = (n) => Array.prototype.indexOf.call(n.parentNode?.childNodes ?? [], n);

/**
 * 인라인 요소로 끝나는 html을 넣은 뒤 커서가 그 요소 안 끝(또는 요소 바로 뒤의 경계)에 있으면, 브라우저는 이어 친 글자를 요소 안에 넣는다.
 * 요소 뒤에 보이지 않는 글자(ZWSP) 하나를 담은 텍스트 노드를 두고 커서를 그 글자 뒤에 둔다. 공백을 덧붙이지 않으므로 바로 문장부호를 쳐도 붙는다.
 * 이 글자는 그 자리에 글자를 치거나 커서가 떠나면 지운다(dropZwspLater). 사이트 에디터(Froala)도 글자를 칠 때 지운다.
 * 커서가 요소 끝이 아니면(사용자가 이미 옮겼으면) 아무것도 하지 않는다
 * @param {HTMLElement} editor @param {string} tag 넣은 html의 마지막 닫는 태그 (trailingInlineTag). 커서 바깥쪽 인라인 요소 가운데 이 태그를 넘는다
 * @returns {boolean} 커서를 옮겼는지
 */
export function caretOutsideInline(editor, tag) {
  const sel = getSelection();
  if (!sel?.rangeCount || !sel.isCollapsed || !sel.focusNode || !editor.contains(sel.focusNode)) return false;
  /** @type {Node} */
  let node = sel.focusNode;
  let offset = sel.focusOffset;
  /** 커서가 끝에 있는 인라인 요소 (안쪽부터) @type {Element[]} */
  const passed = [];
  while (node !== editor && node.parentNode) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (offset < /** @type {Text} */ (node).length) return false;
    } else if (isInline(node) && endsAt(node, offset)) {
      passed.push(/** @type {Element} */ (node));
    } else {
      break;
    }
    offset = indexOf(node) + 1;
    node = node.parentNode;
  }
  // 커서가 요소 경계(줄 안, 인라인 요소 바로 뒤)에 있을 때
  const prev = node.childNodes[offset - 1];
  if (!passed.length && prev && isInline(prev)) passed.push(/** @type {Element} */ (prev));
  const target = passed.find((el) => el.tagName.toUpperCase() === tag) ?? passed[0];
  if (!target) return false;
  // 빈 span으로 감싼다. 사이트 에디터(Froala)는 키를 뗄 때 커서가 든 요소에 보이지 않는 글자와 다른 글자가 함께 있으면
  // 보이지 않는 글자를 지우고 커서를 요소 경계로 되돌린다(줄 요소 바로 아래에 두면 굵게 안으로 돌아간다). span 안에는 그 글자뿐이라 두고 간다
  const box = document.createElement('span');
  const t = document.createTextNode(ZWSP);
  box.append(t);
  target.after(box);
  const r = document.createRange();
  r.setStart(t, 1);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
  dropZwspLater(box);
  return true;
}

/** 지우기(Backspace)로 풀 수 있는 인라인 서식 요소 → 변환에 넘길 태그 */
const FORMAT_TAGS = /** @type {Record<string, import('../transforms.js').InlineTag>} */ ({
  STRONG: 'strong', B: 'strong', EM: 'em', I: 'em', S: 's', STRIKE: 's', DEL: 's', A: 'a',
});

/** @param {Node | null | undefined} n @returns {n is Element} */
const isFormat = (n) => !!n && n.nodeType === Node.ELEMENT_NODE && Object.hasOwn(FORMAT_TAGS, /** @type {Element} */ (n).tagName.toUpperCase());

/** 글자가 없는(빈·보이지 않는 글자만 있는) 텍스트 노드인지 @param {Node | null | undefined} n */
const isBlankText = (n) => !!n && n.nodeType === Node.TEXT_NODE && !(/** @type {Text} */ (n).data.replaceAll(ZWSP, ''));

/** 요소 안의 글자 (보이지 않는 글자는 뺀다) @param {Node} n */
const visibleText = (n) => (n.textContent ?? '').replaceAll(ZWSP, '');

/**
 * 커서 바로 앞에서 끝나는 인라인 서식 요소 (지우기 문맥·unwrap 결과)
 * @typedef {object} InlineEnd
 * @property {HTMLElement} field
 * @property {Element} el  커서에 가장 가까운(안쪽) 서식 요소
 * @property {import('../transforms.js').InlineInfo} inline
 * @property {string} before   그 줄 처음부터 커서까지의 글자 (보이지 않는 글자는 빼고, nbsp는 그대로)
 * @property {boolean} lineEnd 커서 뒤에 그 줄의 내용이 없는지
 * @property {string | null} block 커서가 든 줄 요소의 태그 (lineKind와 같다)
 * @property {() => boolean} intact  커서·요소가 그대로인지 (결과가 늦게 오는 동안 바뀌었으면 false)
 * @property {(open: string, close: string) => void} unwrap  요소를 벗기고 앞에 open, 뒤에 close를 넣고 커서를 close 뒤에 둔다
 * @property {() => void} removeChar  요소의 마지막 글자를 지운다 (변환이 결과를 내지 않았을 때의 평소 지우기)
 */

/**
 * 본문에서 커서 바로 앞이 인라인 서식 요소(strong·b·em·i·s·strike·del·a)의 끝인지 본다. 아니면 null.
 * - 커서가 요소 안 글자 끝이거나(`<strong>굵게|</strong>`), 요소 바로 뒤(`<strong>굵게</strong>|`)일 때. 그 사이의 빈 텍스트 노드·보이지 않는 글자
 *   (caretOutsideInline이 둔 span 포함)는 넘는다
 * - 선택 영역이 있거나, 코드 블록(pre)·인라인 코드 안이거나, 요소에 글자가 없으면 null
 * @returns {InlineEnd | null}
 */
export function readInlineEnd() {
  const rich = richSelector();
  const sel = getSelection();
  if (!rich || !sel?.rangeCount || !sel.isCollapsed || !sel.focusNode) return null;
  const focus = sel.focusNode;
  const focusOffset = sel.focusOffset;
  const at = focus.nodeType === Node.ELEMENT_NODE ? /** @type {Element} */ (focus) : focus.parentElement;
  const editor = /** @type {HTMLElement | null} */ (at?.closest(rich) ?? null);
  if (!editor) return null;
  const found = formatBeforeCaret(editor, focus, focusOffset);
  if (!found) return null;
  const { el, skipped } = found;
  if (el.closest('pre, code') || !editor.contains(el)) return null;
  const text = visibleText(el);
  if (!text) return null;
  const tag = FORMAT_TAGS[el.tagName.toUpperCase()];
  /** @type {import('../transforms.js').InlineInfo} */
  const inline = { tag, text };
  if (tag === 'a') inline.href = el.getAttribute('href') ?? '';
  const line = lineOf(editor, el);
  const toCaret = document.createRange();
  toCaret.setStart(line, 0);
  toCaret.setEnd(focus, focusOffset);
  const afterCaret = document.createRange();
  afterCaret.setStart(focus, focusOffset);
  afterCaret.setEnd(line, line.childNodes.length);
  const rest = afterCaret.cloneContents();
  const html = el.innerHTML;
  return {
    field: editor,
    el,
    inline,
    before: toCaret.toString().replaceAll(ZWSP, ''),
    lineEnd: !visibleText(rest) && !rest.querySelector('img, hr, iframe, video'),
    block: line === editor ? null : line.tagName.toLowerCase(),
    intact() {
      const now = getSelection();
      return !!now?.isCollapsed && now.focusNode === focus && now.focusOffset === focusOffset && el.isConnected && el.innerHTML === html;
    },
    unwrap(open, close) {
      const edit = () => {
        for (const n of skipped) if (n.isConnected) n.remove();
        const o = document.createTextNode(open);
        const c = document.createTextNode(close);
        el.before(o);
        el.after(c);
        el.replaceWith(...el.childNodes);
        // 이어진 텍스트 노드를 합친다. 입력 변환의 before는 커서가 든 텍스트 노드 안만 보므로, 닫는 글자를 다시 치면 `**굵게**`가 한 노드에 있어야 한다
        const [node, offset] = joinText(c, c.length);
        if (o.isConnected) joinText(o, 0);
        editor.focus();
        const r = document.createRange();
        r.setStart(node, offset);
        r.collapse(true);
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(r);
      };
      if (getConfig().editRich?.(editor, edit)) return;
      edit();
    },
    removeChar() {
      const edit = () => {
        for (const n of skipped) if (n.isConnected) n.remove();
        // 요소 안 마지막 글자 뒤에 커서를 두고 지운다 (요소 뒤의 보이지 않는 글자가 아니라 보이는 글자를 지운다)
        const last = lastText(el);
        if (!last) return;
        editor.focus();
        const r = document.createRange();
        r.setStart(last, last.length);
        r.collapse(true);
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(r);
        if (document.execCommand('delete')) return;
        // execCommand가 막힌 환경을 위한 대체 경로
        last.deleteData(last.length - 1, 1);
        editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
      };
      if (getConfig().editRich?.(editor, edit)) return;
      edit();
    },
  };
}

/**
 * 커서(node·offset) 바로 앞에서 끝나는 서식 요소와, 그 사이에 넘은 빈 텍스트 노드·보이지 않는 글자만 담은 span
 * @param {HTMLElement} editor @param {Node} node @param {number} offset
 * @returns {{ el: Element, skipped: Node[] } | null}
 */
function formatBeforeCaret(editor, node, offset) {
  /** @type {Node[]} */
  const skipped = [];
  if (node.nodeType === Node.TEXT_NODE) {
    const t = /** @type {Text} */ (node);
    if (t.data.slice(offset).replaceAll(ZWSP, '')) return null;
    if (t.data.slice(0, offset).replaceAll(ZWSP, '')) {
      // 요소 안 글자 끝의 커서: 바깥으로 올라가며 커서가 끝에 있는 첫(가장 안쪽) 서식 요소
      /** @type {Node} */
      let cur = t;
      while (cur.parentNode && cur.parentNode !== editor) {
        let next = cur.nextSibling;
        while (isBlankText(next)) next = /** @type {Node} */ (next).nextSibling;
        if (next) return null;
        const parent = cur.parentNode;
        if (isFormat(parent)) return { el: parent, skipped };
        if (!isInline(parent)) return null;
        cur = parent;
      }
      return null;
    }
    // 커서 앞이 빈(보이지 않는 글자만 있는) 텍스트 노드: 그 노드 앞에서 찾는다
    skipped.push(t);
    offset = indexOf(t);
    node = /** @type {Node} */ (t.parentNode);
  }
  for (;;) {
    const prev = node.childNodes[offset - 1];
    if (isBlankText(prev)) {
      skipped.push(prev);
      offset--;
    } else if (!prev) {
      // caretOutsideInline이 둔 span(보이지 않는 글자만 있다) 안 처음이면 그 앞으로
      if (node === editor || node.nodeName !== 'SPAN' || visibleText(node) || /** @type {Element} */ (node).querySelector('img, br')) return null;
      skipped.push(node);
      offset = indexOf(node);
      node = /** @type {Node} */ (node.parentNode);
    } else if (isFormat(prev)) {
      // 겹친 서식이면 커서에 가장 가까운 안쪽 요소
      let el = prev;
      for (;;) {
        let last = el.lastChild;
        while (isBlankText(last)) last = /** @type {Node} */ (last).previousSibling;
        if (!isFormat(last)) break;
        el = last;
      }
      return { el, skipped };
    } else {
      return null;
    }
  }
}

/**
 * 텍스트 노드를 앞뒤로 이어진 텍스트 노드와 합친다. 그 노드 안 offset이 합친 노드에서 어디가 되는지 함께 돌려준다
 * @param {Text} t @param {number} offset @returns {[Text, number]}
 */
function joinText(t, offset) {
  while (t.previousSibling?.nodeType === Node.TEXT_NODE) {
    const p = /** @type {Text} */ (t.previousSibling);
    offset += p.length;
    t.insertData(0, p.data);
    p.remove();
  }
  while (t.nextSibling?.nodeType === Node.TEXT_NODE) {
    const n = /** @type {Text} */ (t.nextSibling);
    t.appendData(n.data);
    n.remove();
  }
  return [t, offset];
}

/** 요소 안에서 보이는 글자가 있는 마지막 텍스트 노드 (끝의 보이지 않는 글자는 지운다) @param {Element} el @returns {Text | null} */
function lastText(el) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  /** @type {Text | null} */
  let last = null;
  for (let n = /** @type {Text | null} */ (walker.nextNode()); n; n = /** @type {Text | null} */ (walker.nextNode())) if (n.data.replaceAll(ZWSP, '')) last = n;
  if (last) while (last.data.endsWith(ZWSP)) last.deleteData(last.length - 1, 1);
  return last;
}

/** 지우기를 기다리는 보이지 않는 글자의 정리 신호 @type {AbortController | null} */
let zwspPending = null;

/**
 * caretOutsideInline이 둔 보이지 않는 글자와 감싼 span을 지운다. 저장된 글에 남지 않게 한다.
 * - span에 글자를 쳤으면(input) 보이지 않는 글자를 지우고 span을 벗긴 뒤 커서를 다시 둔다. 입력 변환이 보는 글자(before)에 섞이지 않게
 *   엔진의 input 처리(document capture)보다 먼저 받는다(window capture).
 * - 커서가 span을 떠났는데 보이지 않는 글자만 있으면 span을 지운다.
 * - 한글 조합 중에는 건드리지 않는다(조합이 깨진다). 조합이 끝나면 지운다.
 * @param {HTMLElement} box
 */
function dropZwspLater(box) {
  zwspPending?.abort();
  const ac = new AbortController();
  zwspPending = ac;
  const { signal } = ac;
  let composing = false;
  const done = () => {
    ac.abort();
    if (zwspPending === ac) zwspPending = null;
  };
  const clean = () => {
    if (composing) return;
    if (!box.isConnected) return done();
    const sel = getSelection();
    const focus = sel?.focusNode ?? null;
    const inside = !!focus && box.contains(focus);
    if (!(box.textContent ?? '').replaceAll(ZWSP, '') && !box.querySelector('img, br')) {
      if (inside) return;
      box.remove();
      return done();
    }
    // 커서가 든 텍스트 노드와 위치를 기억해 두고 보이지 않는 글자를 지운다
    let at = inside && focus?.nodeType === Node.TEXT_NODE ? /** @type {number} */ (sel?.focusOffset) : -1;
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let n = /** @type {Text | null} */ (walker.nextNode()); n; n = /** @type {Text | null} */ (walker.nextNode())) {
      for (let i = n.data.indexOf(ZWSP); i >= 0; i = n.data.indexOf(ZWSP)) {
        n.deleteData(i, 1);
        if (n === focus && i < at) at--;
      }
    }
    box.replaceWith(...box.childNodes);
    // 커서를 다시 둔다. 커서가 든 글자를 지운 뒤 그대로 두면 Chrome에서 다음 Enter가 줄을 나누지 못한다
    if (sel && focus && at >= 0 && focus.isConnected) {
      const r = document.createRange();
      r.setStart(focus, at);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    }
    done();
  };
  window.addEventListener('input', (e) => {
    const ie = /** @type {InputEvent} */ (e);
    if (!ie.isComposing && ie.inputType !== 'insertCompositionText') clean();
  }, { capture: true, signal });
  window.addEventListener('compositionstart', () => (composing = true), { capture: true, signal });
  window.addEventListener('compositionend', () => {
    composing = false;
    setTimeout(clean, 0);
  }, { capture: true, signal });
  document.addEventListener('selectionchange', clean, { signal });
}

/** 글자를 본문에 넣을 HTML로 (공백이 접히지 않게: 이어진 공백·끝 공백은 &nbsp;) @param {string} text */
const textHtml = (text) =>
  text
    .replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] ?? c)
    .replace(/ {2}/g, ' &nbsp;')
    .replace(/^ | $/g, '&nbsp;')
    .replace(/\n/g, '<br>');

/** 거울 요소에 옮겨 적을 textarea 스타일 (글자가 놓이는 위치에 영향을 주는 것) */
const MIRROR_PROPS = [
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderStyle',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize', 'fontFamily', 'lineHeight',
  'letterSpacing', 'wordSpacing', 'textAlign', 'textIndent', 'textTransform', 'tabSize', 'direction',
];

/**
 * textarea 안 글자 범위의 화면 위치. textarea는 글자별 위치를 알려 주지 않으므로
 * 같은 스타일의 보이지 않는 div에 글자를 옮겨 적고 그 안의 위치를 잰다
 * @param {HTMLTextAreaElement} ta
 */
function textareaRect(ta, start, end) {
  const cs = getComputedStyle(ta);
  const mirror = document.createElement('div');
  const ms = mirror.style;
  for (const p of MIRROR_PROPS) ms[p] = cs[p];
  Object.assign(ms, {
    position: 'absolute',
    visibility: 'hidden',
    top: '0',
    left: '-9999px',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    overflow: 'hidden',
    height: 'auto',
  });
  // clientWidth는 스크롤바를 뺀 폭이다. 스크롤바가 있으면 글자가 놓이는 폭이 그만큼 줄어든다
  ms.boxSizing = 'border-box';
  ms.width = `${ta.clientWidth + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth)}px`;
  const value = ta.value;
  mirror.textContent = value.slice(0, start);
  const mark = document.createElement('span');
  // 빈 범위도 높이를 갖게 한다
  mark.textContent = value.slice(start, end) || '\u200B';
  mirror.append(mark);
  document.body.append(mirror);
  const m = mirror.getBoundingClientRect();
  const k = mark.getBoundingClientRect();
  mirror.remove();

  const t = ta.getBoundingClientRect();
  const x = t.left + (k.left - m.left) - ta.scrollLeft;
  const y = t.top + (k.top - m.top) - ta.scrollTop;
  return new DOMRect(x, y, k.width, k.height);
}
