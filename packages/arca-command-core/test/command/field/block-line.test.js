// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { preLine, trimBlockEnd, lineAfter, isEmptyBlock } from '../../../src/command/field/block-line.js';

/** html로 만든 본문 @param {string} html */
function body(html) {
  const el = document.createElement('div');
  el.innerHTML = html;
  return el;
}

/** el 안에서 data가 든 첫 글자 노드 @param {Element} el @param {string} data */
function textOf(el, data) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t; t = w.nextNode()) if (/** @type {Text} */ (t).data === data) return /** @type {Text} */ (t);
  throw new Error(`글자 노드 없음: ${data}`);
}

describe('코드 블록 안의 줄 (preLine)', () => {
  it('<br>로 나뉜 둘째 줄 처음이면 lineStart, 앞의 <br> 자리를 준다', () => {
    const ed = body('<pre>code<br>```</pre>');
    const pre = /** @type {HTMLElement} */ (ed.firstChild);
    const l = preLine(pre, textOf(ed, '```'), 3);
    expect(l).toMatchObject({ before: '```', lineStart: true, lineEnd: true, breakAfter: null });
    expect(l.breakBefore).toEqual({ node: pre, offset: 1 });
  });

  it('글자 안의 \\n으로 나뉜 줄도 본다', () => {
    const ed = body('<pre>code\n```\nmore</pre>');
    const pre = /** @type {HTMLElement} */ (ed.firstChild);
    const t = /** @type {Text} */ (pre.firstChild);
    const l = preLine(pre, t, 8);
    expect(l).toMatchObject({ before: '```', lineStart: true, lineEnd: true });
    expect(l.breakBefore).toEqual({ node: t, offset: 4 });
    expect(l.breakAfter).toEqual({ node: t, offset: 9 });
  });

  it('줄에 다른 글자가 있으면 lineStart·lineEnd가 아니다', () => {
    const ed = body('<pre>code<br><span>a</span>```b</pre>');
    const pre = /** @type {HTMLElement} */ (ed.firstChild);
    const l = preLine(pre, textOf(ed, '```b'), 3);
    expect(l).toMatchObject({ before: '```', lineStart: false, lineEnd: false, breakBefore: null, breakAfter: null });
  });

  it('첫 줄이면 breakBefore가 없고, 뒤의 <br> 자리를 준다', () => {
    const ed = body('<pre>```<br>more</pre>');
    const pre = /** @type {HTMLElement} */ (ed.firstChild);
    const l = preLine(pre, textOf(ed, '```'), 3);
    expect(l).toMatchObject({ lineStart: true, lineEnd: true, breakBefore: null });
    expect(l.breakAfter).toEqual({ node: pre, offset: 2 });
  });
});

describe('블록 밖으로 나가기 도우미', () => {
  it('trimBlockEnd: 코드 블록 끝의 빈 줄을 지운다', () => {
    const ed = body('<pre>code<br><br><span><br></span></pre><pre>a\n\n</pre>');
    const [a, b] = /** @type {HTMLElement[]} */ ([...ed.children]);
    trimBlockEnd(a);
    trimBlockEnd(b);
    expect(ed.innerHTML).toBe('<pre>code</pre><pre>a</pre>');
  });

  it('trimBlockEnd: 다 지우면 빈 코드 블록이 된다', () => {
    const ed = body('<pre><br></pre>');
    trimBlockEnd(/** @type {HTMLElement} */ (ed.firstChild));
    expect(ed.innerHTML).toBe('<pre></pre>');
    expect(isEmptyBlock(/** @type {Element} */ (ed.firstChild))).toBe(true);
  });

  it('lineAfter: 뒤에 빈 줄이 있으면 그것을, 없으면 <p><br></p>를 둔다', () => {
    const ed = body('<pre>a</pre><p></p><pre>b</pre><p>글</p>');
    const [a, , b] = [...ed.children];
    expect(lineAfter(a, false)).toBe(ed.children[1]);
    const made = lineAfter(b, false);
    expect(ed.innerHTML).toBe('<pre>a</pre><p><br></p><pre>b</pre><p><br></p><p>글</p>');
    expect(made).toBe(ed.children[3]);
  });

  it('lineAfter: 블록을 지우면 빈 줄이 그 자리에 남는다', () => {
    const ed = body('<p>앞</p><pre></pre>');
    lineAfter(/** @type {Element} */ (ed.children[1]), true);
    expect(ed.innerHTML).toBe('<p>앞</p><p><br></p>');
  });
});
