// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configure } from '../../../src/command/config.js';
import { registerTransform } from '../../../src/command/transforms.js';
import { setupFieldTransforms } from '../../../src/command/field/transform.js';
import { readInlineEnd, ZWSP } from '../../../src/command/field/text-field.js';

/**
 * 입력 변환의 지우기(deletes·unwrap): 본문에서 인라인 서식 끝의 커서로 친 Backspace.
 * 실제 에디터(Froala)·브라우저의 지우기·실행 취소는 브라우저 테스트(ui·smoke의 /tmd)가 본다.
 * 여기서는 서식 끝을 찾는 판단, 넘기는 문맥, 기본 지우기를 막는지, unwrap으로 바꾼 DOM과 커서를 본다
 */

const tick = () => new Promise((r) => setTimeout(r, 0));

/** @type {HTMLElement} */
let editor;
/** @type {AbortController} */
let ac;
/** @type {boolean} */
let busy;
/** 에디터로 감싼 횟수 (editRich) */
let edits = 0;

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // happy-dom에는 execCommand가 없다. 엔진의 대체 경로를 타게 한다
  /** @type {any} */ (document).execCommand = () => false;
  configure({ richFields: ['div.body'], plainFields: [], editRich: null });
  ac = new AbortController();
  busy = false;
  edits = 0;
  setupFieldTransforms(ac.signal, () => busy);
});

afterEach(() => {
  ac.abort();
  editor?.remove();
  configure({ richFields: [], editRich: null });
  vi.restoreAllMocks();
});

/** 본문을 만들고 커서를 둔다 @param {string} html @param {(root: HTMLElement) => [Node, number]} at */
function setup(html, at) {
  editor = document.createElement('div');
  editor.className = 'body';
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

/** Backspace keydown을 보내고 결과를 기다린다 @returns {Promise<KeyboardEvent>} */
async function backspace(opts = {}) {
  const e = new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true, ...opts });
  editor.dispatchEvent(e);
  await tick();
  return e;
}

/** 지금 커서 (텍스트 노드 글자, 위치) */
function caret() {
  const sel = /** @type {Selection} */ (getSelection());
  return [sel.focusNode?.textContent, sel.focusOffset];
}

/** 마크다운 입력 모드처럼 서식을 마크다운 글자로 푸는 변환 */
const md = () => {
  const transform = vi.fn(({ inputType, inline }) => {
    if (inputType !== 'delete' || !inline) return null;
    if (inline.tag === 'strong') return { unwrap: { open: '**', close: '*' } };
    if (inline.tag === 'em') return { unwrap: { open: '*', close: '' } };
    if (inline.tag === 'a') return { unwrap: { open: '[', close: `](${inline.href}` } };
    return null;
  });
  registerTransform({ places: ['body'], triggers: ['*'], deletes: true, transform }, ac.signal);
  return transform;
};

const lastText = (root, sel) => /** @type {Text} */ (root.querySelector(sel)?.lastChild);

describe('지우기로 서식 풀기', () => {
  it('서식 바로 뒤에서 Backspace → 서식을 벗기고 open·close 글자를 넣는다. 커서는 close 뒤', async () => {
    const transform = md();
    setup('<p>가 <strong>굵게</strong></p>', (root) => [/** @type {Element} */ (root.firstElementChild), 2]);
    const e = await backspace();
    expect(e.defaultPrevented).toBe(true);
    expect(editor.innerHTML).toBe('<p>가 **굵게*</p>');
    // 텍스트 노드를 합쳐 다시 `*`를 치면 입력 변환이 `**굵게**`를 한 번에 본다
    expect(caret()).toEqual(['가 **굵게*', 7]);
    expect(transform).toHaveBeenCalledWith({
      before: '가 굵게', lineStart: true, lineEnd: true, rich: true, data: '', block: 'p', inputType: 'delete', inline: { tag: 'strong', text: '굵게' },
    });
  });

  it('요소 안 글자 끝의 커서도 서식 끝으로 본다', async () => {
    md();
    setup('<p><strong>굵게</strong> 뒤</p>', (root) => [lastText(root, 'strong'), 2]);
    await backspace();
    expect(editor.innerHTML).toBe('<p>**굵게* 뒤</p>');
    expect(caret()).toEqual(['**굵게* 뒤', 5]);
  });

  it('caretOutsideInline이 둔 보이지 않는 글자 뒤의 커서도 서식 끝으로 보고, 그 글자는 지운다', async () => {
    md();
    setup(`<p><strong>굵게</strong><span>${ZWSP}</span></p>`, (root) => [/** @type {Text} */ (root.querySelector('span')?.firstChild), 1]);
    await backspace();
    expect(editor.innerHTML).toBe('<p>**굵게*</p>');
  });

  it('b·i·strike·del은 strong·em·s로 맞추고, 링크는 href를 넘긴다', () => {
    for (const [html, tag] of [['<b>x</b>', 'strong'], ['<i>x</i>', 'em'], ['<strike>x</strike>', 's'], ['<del>x</del>', 's'], ['<s>x</s>', 's']]) {
      setup(`<p>${html}</p>`, (root) => [/** @type {Element} */ (root.firstElementChild), 1]);
      expect(readInlineEnd()?.inline).toEqual({ tag, text: 'x' });
      editor.remove();
    }
    setup('<p><a href="https://a.b/c">링크</a></p>', (root) => [/** @type {Element} */ (root.firstElementChild), 1]);
    expect(readInlineEnd()?.inline).toEqual({ tag: 'a', text: '링크', href: 'https://a.b/c' });
  });

  it('링크: 앞에 [, 뒤에 ](주소', async () => {
    md();
    setup('<p><a href="https://a.b">링크</a></p>', (root) => [/** @type {Element} */ (root.firstElementChild), 1]);
    await backspace();
    expect(editor.innerHTML).toBe('<p>[링크](https://a.b</p>');
  });

  it('겹친 서식은 커서에 가장 가까운 안쪽 요소만 벗기고, 바깥 서식은 둔다', async () => {
    const transform = md();
    setup('<p><strong><em>글</em></strong></p>', (root) => [/** @type {Element} */ (root.firstElementChild), 1]);
    await backspace();
    expect(transform).toHaveBeenCalledWith(expect.objectContaining({ inline: { tag: 'em', text: '글' } }));
    expect(editor.innerHTML).toBe('<p><strong>*글</strong></p>');
  });

  it('안쪽 서식은 그대로 두고 바깥 요소만 벗긴다', async () => {
    md();
    setup('<p><strong>가<em>나</em>다</strong></p>', (root) => [/** @type {Element} */ (root.firstElementChild), 1]);
    await backspace();
    expect(editor.innerHTML).toBe('<p>**가<em>나</em>다*</p>');
  });

  it('서식 안 중간·시작의 커서, 서식 뒤에 글자가 있는 커서, 선택 영역은 평소대로 지운다', async () => {
    const transform = md();
    for (const [html, at] of /** @type {[string, (root: HTMLElement) => [Node, number]][]} */ ([
      ['<p><strong>굵게</strong></p>', (root) => [lastText(root, 'strong'), 1]],
      ['<p><strong>굵게</strong></p>', (root) => [lastText(root, 'strong'), 0]],
      ['<p><strong>굵게</strong>x</p>', (root) => [lastText(root, 'p'), 1]],
      ['<p>글자</p>', (root) => [lastText(root, 'p'), 2]],
      ['<p><code>코드</code></p>', (root) => [/** @type {Element} */ (root.firstElementChild), 1]],
      ['<pre><strong>굵게</strong></pre>', (root) => [/** @type {Element} */ (root.firstElementChild), 1]],
    ])) {
      setup(html, at);
      const e = await backspace();
      expect(e.defaultPrevented, html).toBe(false);
      expect(editor.innerHTML).toBe(html);
      editor.remove();
    }
    setup('<p><strong>굵게</strong></p>', (root) => [lastText(root, 'strong'), 0]);
    getSelection()?.extend(lastText(editor, 'strong'), 2);
    expect((await backspace()).defaultPrevented).toBe(false);
    expect(transform).not.toHaveBeenCalled();
  });

  it('deletes가 아닌 변환뿐이면·조합 중·Ctrl·명령어 목록이 열려 있으면 막지 않는다', async () => {
    const transform = vi.fn(() => ({ unwrap: { open: '**', close: '*' } }));
    const nd = new AbortController();
    registerTransform({ places: ['body'], transform }, nd.signal);
    setup('<p><strong>굵게</strong></p>', (root) => [/** @type {Element} */ (root.firstElementChild), 1]);
    expect((await backspace()).defaultPrevented).toBe(false);
    nd.abort();
    md();
    expect((await backspace({ isComposing: true })).defaultPrevented).toBe(false);
    expect((await backspace({ ctrlKey: true })).defaultPrevented).toBe(false);
    busy = true;
    expect((await backspace()).defaultPrevented).toBe(false);
    expect(editor.innerHTML).toBe('<p><strong>굵게</strong></p>');
    expect(transform).not.toHaveBeenCalled();
  });

  it('결과가 없으면 막은 대신 서식의 마지막 글자를 지운다', async () => {
    registerTransform({ places: ['body'], deletes: true, transform: () => null }, ac.signal);
    setup(`<p><strong>굵게</strong><span>${ZWSP}</span></p>`, (root) => [/** @type {Text} */ (root.querySelector('span')?.firstChild), 1]);
    expect((await backspace()).defaultPrevented).toBe(true);
    expect(editor.innerHTML).toBe('<p><strong>굵</strong></p>');
  });

  it('글자를 칠 때 온 unwrap·지우기에서 온 다른 결과는 버린다', async () => {
    registerTransform({ places: ['body'], deletes: true, transform: () => ({ length: 0, write: 'X' }) }, ac.signal);
    setup('<p><strong>굵게</strong></p>', (root) => [/** @type {Element} */ (root.firstElementChild), 1]);
    await backspace();
    // write는 지우기에서 받지 않으므로 결과가 없는 것과 같다 (마지막 글자를 지운다)
    expect(editor.innerHTML).toBe('<p><strong>굵</strong></p>');
  });

  it('결과가 늦게 오는 동안 커서를 옮겼으면 아무것도 하지 않는다', async () => {
    /** @type {(v: any) => void} */
    let resolve = () => {};
    registerTransform({ places: ['body'], deletes: true, transform: () => new Promise((r) => (resolve = r)) }, ac.signal);
    setup('<p>앞 <strong>굵게</strong></p>', (root) => [/** @type {Element} */ (root.firstElementChild), 2]);
    await backspace();
    const r = document.createRange();
    r.setStart(/** @type {Text} */ (editor.querySelector('p')?.firstChild), 0);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(r);
    resolve({ unwrap: { open: '**', close: '*' } });
    await tick();
    expect(editor.innerHTML).toBe('<p>앞 <strong>굵게</strong></p>');
  });

  it('beforeinput(deleteContentBackward)으로 와도 처리한다', async () => {
    md();
    setup('<p><em>기울임</em></p>', (root) => [/** @type {Element} */ (root.firstElementChild), 1]);
    const e = new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true });
    editor.dispatchEvent(e);
    await tick();
    expect(e.defaultPrevented).toBe(true);
    expect(editor.innerHTML).toBe('<p>*기울임</p>');
  });

  it('사이트 에디터가 있으면 그 실행 취소 단계로 감싼다 (editRich)', async () => {
    configure({ editRich: (_field, edit) => (edits++, edit(), true) });
    md();
    setup('<p><strong>굵게</strong></p>', (root) => [/** @type {Element} */ (root.firstElementChild), 1]);
    await backspace();
    expect(edits).toBe(1);
    expect(editor.innerHTML).toBe('<p>**굵게*</p>');
  });
});
