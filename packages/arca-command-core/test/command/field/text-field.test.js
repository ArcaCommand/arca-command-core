// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { trailingInlineTag, caretOutsideInline, ZWSP } from '../../../src/command/field/text-field.js';

/**
 * 인라인 요소로 끝나는 write 뒤의 커서 (caretOutsideInline). 실제 에디터·브라우저의 글자 넣기는 브라우저 테스트(smoke·ui의 /tmd)가 본다.
 * 여기서는 커서를 요소 밖으로 옮기는 판단과, 이어 친 글자가 요소 밖에 들어가는지·보이지 않는 글자를 지우는지를 DOM으로 본다
 */

/** @type {HTMLElement} */
let editor;
afterEach(() => editor?.remove());

/** 본문을 만들고 커서를 둔다 @param {string} html @param {(root: HTMLElement) => [Node, number]} at */
function setup(html, at) {
  editor = document.createElement('div');
  editor.contentEditable = 'true';
  editor.innerHTML = html;
  document.body.append(editor);
  const [node, offset] = at(editor);
  const r = document.createRange();
  r.setStart(node, offset);
  r.collapse(true);
  getSelection()?.removeAllRanges();
  getSelection()?.addRange(r);
}

/** 브라우저처럼 커서가 있는 텍스트 노드에 글자를 넣고 input을 보낸다 (커서가 텍스트 노드에 있을 때만) @param {string} text */
function typeAtCaret(text) {
  const sel = /** @type {Selection} */ (getSelection());
  const node = /** @type {Text} */ (sel.focusNode);
  const at = sel.focusOffset;
  node.insertData(at, text);
  const r = document.createRange();
  r.setStart(node, at + text.length);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
  editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
}

const strongText = (root) => /** @type {Text} */ (root.querySelector('strong')?.firstChild);

describe('trailingInlineTag', () => {
  it('인라인 요소로 끝나는 html이면 그 태그', () => {
    expect(trailingInlineTag('<strong>굵게</strong>')).toBe('STRONG');
    expect(trailingInlineTag('<a href="x"><code>c</code></a> ')).toBe('A');
    expect(trailingInlineTag('<em>기울임</em>')).toBe('EM');
  });
  it('글자·블록으로 끝나면 null', () => {
    expect(trailingInlineTag('<strong>굵게</strong>&nbsp;')).toBeNull();
    expect(trailingInlineTag('<b>x</b> 뒤')).toBeNull();
    expect(trailingInlineTag('<details><summary>a</summary></details>')).toBeNull();
    expect(trailingInlineTag('글자')).toBeNull();
  });
});

describe('caretOutsideInline', () => {
  it('요소 안 끝의 커서를 요소 뒤 보이지 않는 글자 뒤로 옮기고, 이어 친 글자는 요소 밖에 들어간다', () => {
    setup('<p>가 <strong>굵게</strong></p>', (root) => [strongText(root), 2]);
    expect(caretOutsideInline(editor, 'STRONG')).toBe(true);
    expect(editor.innerHTML).toBe(`<p>가 <strong>굵게</strong><span>${ZWSP}</span></p>`);
    typeAtCaret('.');
    // 친 글자는 굵은 글씨 밖에, 보이지 않는 글자는 지운다 (공백도 끼지 않는다)
    expect(editor.innerHTML).toBe('<p>가 <strong>굵게</strong>.</p>');
  });

  it('요소 바로 뒤의 경계에 있는 커서도 옮긴다', () => {
    setup('<p>가 <em>기울임</em></p>', (root) => [/** @type {Element} */ (root.firstElementChild), 2]);
    expect(caretOutsideInline(editor, 'EM')).toBe(true);
    typeAtCaret('x');
    expect(editor.innerHTML).toBe('<p>가 <em>기울임</em>x</p>');
  });

  it('겹친 인라인 요소는 넣은 html의 마지막 태그 밖으로 (그 바깥의 요소는 넘지 않는다)', () => {
    setup('<p><u>밑줄 <a href="#"><code>c</code></a></u></p>', (root) => [/** @type {Text} */ (root.querySelector('code')?.firstChild), 1]);
    expect(caretOutsideInline(editor, 'A')).toBe(true);
    typeAtCaret('x');
    expect(editor.innerHTML).toBe('<p><u>밑줄 <a href="#"><code>c</code></a>x</u></p>');
  });

  it('요소 끝이 아니면(커서 뒤에 요소의 글자가 있으면) 옮기지 않는다', () => {
    setup('<p><strong>굵게</strong></p>', (root) => [strongText(root), 1]);
    expect(caretOutsideInline(editor, 'STRONG')).toBe(false);
    expect(editor.innerHTML).toBe('<p><strong>굵게</strong></p>');
  });

  it('커서가 요소 밖 글자에 있으면 옮기지 않는다', () => {
    setup('<p><strong>굵게</strong>뒤</p>', (root) => [/** @type {Text} */ (root.firstElementChild?.lastChild), 1]);
    expect(caretOutsideInline(editor, 'STRONG')).toBe(false);
  });

  it('글자를 치지 않고 커서가 떠나면 보이지 않는 글자를 지운다', async () => {
    setup('<p>가 <strong>굵게</strong></p>', (root) => [strongText(root), 2]);
    caretOutsideInline(editor, 'STRONG');
    const r = document.createRange();
    r.setStart(/** @type {Text} */ (editor.querySelector('p')?.firstChild), 0);
    r.collapse(true);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(r);
    document.dispatchEvent(new Event('selectionchange'));
    expect(editor.innerHTML).toBe('<p>가 <strong>굵게</strong></p>');
  });

  it('한글 조합 중에는 지우지 않고, 조합이 끝나면 지운다', async () => {
    setup('<p><strong>굵게</strong></p>', (root) => [strongText(root), 2]);
    caretOutsideInline(editor, 'STRONG');
    editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const t = /** @type {Text} */ (getSelection()?.focusNode);
    t.insertData(1, '가');
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: '가', isComposing: true }));
    document.dispatchEvent(new Event('selectionchange'));
    expect(t.data).toBe(`${ZWSP}가`);
    editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    expect(editor.innerHTML).toBe('<p><strong>굵게</strong>가</p>');
  });
});
