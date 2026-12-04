/**
 * 본문(contenteditable)의 줄 요소 안을 다루는 DOM 도우미 (text-field.js가 쓴다). 선택 영역을 건드리지 않는 순수 DOM 함수만 둔다.
 *
 * - 코드 블록(<pre>)은 블록 하나에 여러 줄이 든다. 줄은 `<br>`이나 글자 안의 `\n`으로 나뉜다(브라우저·사이트 에디터마다 다르다).
 *   preLine은 그 안에서 커서가 든 줄을 찾는다(입력 변환 문맥의 before·lineStart·lineEnd를 pre 안의 줄 기준으로).
 * - 입력 변환의 exit 결과(블록 밖으로 나가기)가 지운 뒤 블록을 정리하고 뒤에 빈 줄을 둘 때 쓴다.
 */

/** @typedef {{ node: Node, offset: number }} Point */

/** 글자를 담지 않아도 내용으로 보는 요소 */
const CONTENT = 'img, hr, iframe, video';

/** 블록 안의 글자 노드와 빈 요소(<br>·<img> 등)를 문서 순서로 @param {Node} root @returns {Node[]} */
function leaves(root) {
  /** @type {Node[]} */
  const out = [];
  const walk = (/** @type {Node} */ n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === Node.TEXT_NODE || (c.nodeType === Node.ELEMENT_NODE && !c.firstChild)) out.push(c);
      else if (c.nodeType === Node.ELEMENT_NODE) walk(c);
    }
  };
  walk(root);
  return out;
}

/** @param {Node} n */
const isBr = (n) => n.nodeName === 'BR';

/**
 * 코드 블록(pre) 안에서 커서(node의 offset, node는 pre 안의 글자 노드)가 든 줄.
 * - before: 커서 앞 같은 줄의 글자 (node 안만. node 안에 `\n`이 있으면 그 뒤부터)
 * - lineStart: before가 그 줄 처음부터인지 / lineEnd: 커서 뒤에 그 줄의 내용이 없는지
 * - breakBefore: 그 줄 앞의 줄바꿈(`<br>`·`\n`) 바로 앞 자리. 첫 줄이면 null (lineStart일 때만)
 * - breakAfter: 그 줄 뒤의 줄바꿈 바로 뒤 자리. 마지막 줄이면 null (lineEnd일 때만)
 * @param {HTMLElement} pre @param {Text} node @param {number} offset
 * @returns {{ before: string, lineStart: boolean, lineEnd: boolean, breakBefore: Point | null, breakAfter: Point | null }}
 */
export function preLine(pre, node, offset) {
  const all = leaves(pre);
  const at = all.indexOf(node);
  const head = node.data.slice(0, offset);
  const nl = head.lastIndexOf('\n');
  const before = head.slice(nl + 1);

  let lineStart = true;
  /** @type {Point | null} */
  let breakBefore = null;
  if (nl >= 0) {
    breakBefore = { node, offset: nl };
  } else {
    for (let i = at - 1; i >= 0; i--) {
      const n = all[i];
      if (isBr(n)) {
        breakBefore = beforeNode(n);
        break;
      }
      if (n.nodeType === Node.TEXT_NODE) {
        const t = /** @type {Text} */ (n).data;
        if (!t) continue;
        const j = t.lastIndexOf('\n');
        if (j === t.length - 1) breakBefore = { node: n, offset: j };
        else lineStart = false;
        break;
      }
      if (/** @type {Element} */ (n).matches(CONTENT)) {
        lineStart = false;
        break;
      }
    }
  }

  let lineEnd = true;
  /** @type {Point | null} */
  let breakAfter = null;
  const tail = node.data.slice(offset);
  const k = tail.indexOf('\n');
  if (k >= 0) {
    if (k === 0) breakAfter = { node, offset: offset + 1 };
    else lineEnd = false;
  } else if (tail) {
    lineEnd = false;
  } else {
    for (let i = at + 1; i < all.length; i++) {
      const n = all[i];
      if (isBr(n)) {
        breakAfter = afterNode(n);
        break;
      }
      if (n.nodeType === Node.TEXT_NODE) {
        const t = /** @type {Text} */ (n).data;
        if (!t) continue;
        if (t[0] === '\n') breakAfter = { node: n, offset: 1 };
        else lineEnd = false;
        break;
      }
      if (/** @type {Element} */ (n).matches(CONTENT)) {
        lineEnd = false;
        break;
      }
    }
  }
  return { before, lineStart, lineEnd, breakBefore: lineStart ? breakBefore : null, breakAfter: lineEnd ? breakAfter : null };
}

/** @param {Node} n @returns {Point} */
const beforeNode = (n) => ({ node: /** @type {Node} */ (n.parentNode), offset: indexIn(n) });
/** @param {Node} n @returns {Point} */
const afterNode = (n) => ({ node: /** @type {Node} */ (n.parentNode), offset: indexIn(n) + 1 });
/** @param {Node} n */
const indexIn = (n) => Array.prototype.indexOf.call(n.parentNode?.childNodes ?? [], n);

/**
 * 코드 블록 끝의 빈 줄(`<br>`·끝의 `\n`·빈 글자 노드·그것만 남은 인라인 요소)을 지운다. 코드 블록 밖으로 나간 뒤 블록 끝에 빈 줄이 남지 않게
 * @param {HTMLElement} pre
 */
export function trimBlockEnd(pre) {
  for (;;) {
    const all = leaves(pre);
    const last = all[all.length - 1];
    if (!last) return;
    if (last.nodeType === Node.TEXT_NODE) {
      const t = /** @type {Text} */ (last);
      const kept = t.data.replace(/\n+$/, '');
      if (kept) {
        if (kept !== t.data) t.data = kept;
        return;
      }
    } else if (!isBr(last) && /** @type {Element} */ (last).matches(CONTENT)) {
      return;
    }
    // 지우고, 그 때문에 빈 인라인 요소(pre 바로 아래까지)도 지운다
    let gone = /** @type {Node} */ (last);
    while (gone.parentNode && gone.parentNode !== pre && gone.parentNode.childNodes.length === 1) gone = gone.parentNode;
    gone.parentNode?.removeChild(gone);
  }
}

/** 줄(블록)에 내용이 없는지 (글자·그림 등. `<br>`은 내용으로 보지 않는다) @param {Element} el */
export const isEmptyBlock = (el) => !el.textContent?.replace(/​/g, '') && !el.querySelector(CONTENT);

/**
 * 블록 밖으로 나갈 때 커서를 둘 빈 줄. block 바로 뒤에 빈 줄(p·div)이 있으면 그것을(`<br>`이 없으면 넣어서), 없으면 `<p><br></p>`를 만들어 둔다.
 * block이 비었으면(remove) 지운다
 * @param {Element} block 나갈 블록 (pre·목록 등) @param {boolean} remove block을 지울지
 * @returns {HTMLElement}
 */
export function lineAfter(block, remove) {
  let next = block.nextSibling;
  while (next && next.nodeType === Node.TEXT_NODE && !next.textContent?.trim()) next = next.nextSibling;
  /** @type {HTMLElement} */
  let line;
  if (next?.nodeType === Node.ELEMENT_NODE && /** @type {Element} */ (next).matches('p, div') && isEmptyBlock(/** @type {Element} */ (next))) {
    line = /** @type {HTMLElement} */ (next);
    if (!line.querySelector('br')) {
      line.replaceChildren();
      line.append(block.ownerDocument.createElement('br'));
    }
  } else {
    line = block.ownerDocument.createElement('p');
    line.append(block.ownerDocument.createElement('br'));
    block.after(line);
  }
  if (remove) block.remove();
  return line;
}
