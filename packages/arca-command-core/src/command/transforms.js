/**
 * 입력 변환 레지스트리. 입력 필드(본문·댓글창)에 친 글자를 그 자리에서 바꾸는 기능(예: 마크다운 입력 모드의 `**굵게**` → 굵은 글씨)을
 * registerTransform으로 등록하면, 등록해 둔 동안 엔진(field/transform.js)이 사용자가 글자를 칠 때마다 transform을 호출한다.
 *
 * - 키·한글 조합·명령어 목록과의 겹침·글자 바꾸기는 엔진이 맡고, 변환은 받은 글자(before)를 보고 무엇으로 바꿀지만 돌려준다.
 * - 켜고 끄기는 등록과 정리로 한다: 모드를 켜면 등록하고, 끄면 signal을 abort한다.
 * - 다른 스크립트의 변환은 bridge.js가 이 스펙의 프록시 정의로 바꿔 등록한다(transform은 메시지로 호출한다).
 *   그래서 문맥과 결과는 JSON으로 옮길 수 있는 값이고, transform은 Promise를 돌려줘도 된다.
 */

/**
 * @typedef {'body' | 'comment'} TransformPlace  body: HTML을 넣을 수 있는 입력 필드, comment: 글자만 넣는 입력 필드
 *
 * @typedef {object} TransformDef
 * @property {TransformPlace[]} places  쓸 곳
 * @property {string[]} [triggers]  이 글자를 쳤을 때만 transform을 부른다 (한 글자씩. 없으면 친 글자마다)
 * @property {(ctx: TransformContext) => TransformResult | Promise<TransformResult>} transform
 *
 * @typedef {object} TransformContext
 * @property {string} before     커서 앞 같은 줄의 글자 (본문은 커서가 있는 텍스트 노드 안만, 길면 뒤의 MAX_BEFORE자만). 방금 친 글자가 끝에 있다.
 *   본문의 nbsp(U+00A0)는 공백으로 바꿔 넘긴다
 *   커서가 코드 블록(pre) 안이면 pre 안의 지금 줄(앞의 `<br>`·`
` 뒤)부터다
 * @property {boolean} lineStart before가 줄 처음부터인지 (`# ` 같은 줄 처음 문법을 볼 때). pre 안이면 pre 안의 지금 줄 처음부터인지
 * @property {boolean} lineEnd   커서 뒤에 그 줄의 내용이 없는지 (line 결과는 lineStart·lineEnd가 둘 다 참일 때만 받는다). pre 안이면 pre 안의 지금 줄 기준
 * @property {boolean} rich      HTML을 넣을 수 있는 칸인지
 * @property {string} data       방금 친 글자
 * @property {string | null} block 커서가 든 줄 요소의 태그 (소문자. 'p'·'div'·'li'·'h1'~'h6'·'blockquote'·'pre'·'summary').
 *   줄 요소 밖(칸 바로 아래 글자)이거나 plain 칸(댓글창)이면 null
 *
 * 변환 결과. 없으면(null·undefined) 바꾸지 않는다
 * - write: before 끝의 length자를 바꿔 쓴다. 문자열은 글자, { html, text }는 rich 칸에 html·plain 칸에 text.
 *   html 안의 CARET_MARK 자리에 커서를 둔다(없으면 넣은 것 뒤). html이 인라인 요소로 끝나면 이어 친 글자는 그 요소 밖에 들어간다
 * - block: before 끝의 length자를 지우고 그 줄을 block 모양으로 바꾼다 (rich 칸만. plain 칸에서는 아무것도 하지 않는다)
 * - line: 커서가 있는 줄 전체를 rich 칸은 html(블록 요소도 된다. 예: <details>)로, plain 칸은 text로 바꾼다.
 *   html 안의 CARET_MARK(`<span data-caret></span>`) 자리에 커서를 둔다(없으면 넣은 것 뒤). 바꾼 블록이 칸의 마지막이면 뒤에 빈 줄을 둔다.
 *   줄에 친 문법 말고 다른 내용이 있으면(lineStart·lineEnd가 아니면) 바꾸지 않는다
 * - exit: before 끝의 length자를 지우고 커서가 든 블록(pre, 목록 항목이면 그 목록, 그 밖의 줄은 그 줄) 바로 뒤의 빈 줄로 커서를 옮긴다
 *   (뒤에 빈 줄이 없으면 `<p><br></p>`를 둔다). 지워서 그 줄이 비면 줄도 없애고, 블록이 통째로 비면 블록도 지운다.
 *   rich 칸만, 줄 요소 안일 때만 (plain 칸·줄 요소 밖에서는 아무것도 하지 않는다)
 * @typedef {null | undefined | { length: number, write: string | { html: string, text: string } } | { length: number, block: BlockKind }
 *   | { line: { html: string, text: string } } | { length: number, exit: true }} TransformResult
 *
 * @typedef {'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'blockquote' | 'pre' | 'ul' | 'ol'} BlockKind
 */

/** 줄 모양으로 받는 것 */
export const BLOCK_KINDS = Object.freeze(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'ul', 'ol']);

/** write·line 결과의 html에서 커서를 둘 자리 */
export const CARET_MARK = '<span data-caret></span>';

/** transform에 넘기는 before의 최대 길이 */
export const MAX_BEFORE = 500;

/** @type {Set<TransformDef>} */
const registry = new Set();

/**
 * @param {TransformDef} def
 * @param {AbortSignal} signal abort되면 뺀다
 */
export function registerTransform(def, signal) {
  if (signal.aborted) return;
  registry.add(def);
  signal.addEventListener('abort', () => registry.delete(def), { once: true });
}

/**
 * 그 칸에서 쓸 변환 (등록한 순서)
 * @param {boolean} rich HTML을 넣을 수 있는 칸이면 true (body), 아니면 false (comment)
 */
export function listTransforms(rich) {
  return [...registry].filter((t) => t.places.includes(rich ? 'body' : 'comment'));
}

/** 그 글자를 쳤을 때 부를 변환인지 @param {TransformDef} t @param {string} data */
export const triggeredBy = (t, data) => !t.triggers?.length || t.triggers.includes(data.slice(-1));

/**
 * 변환 결과의 모양을 확인한다 (다른 스크립트가 메시지로 보낸 것이라 믿지 않는다). 틀렸으면 null
 * @param {unknown} r @param {number} max before의 길이 (length가 이보다 길면 틀림)
 * @returns {{ length: number, write: string | { html: string, text: string } } | { length: number, block: BlockKind } | { line: { html: string, text: string } }
 *   | { length: number, exit: true } | null}
 */
export function readTransformResult(r, max) {
  if (!r || typeof r !== 'object') return null;
  const x = /** @type {Record<string, any>} */ (r);
  if ('line' in x) {
    const l = x.line;
    return l && typeof l === 'object' && typeof l.html === 'string' && typeof l.text === 'string' ? { line: { html: l.html, text: l.text } } : null;
  }
  const length = x.length;
  if (!Number.isInteger(length) || length < 0 || length > max) return null;
  if ('write' in x) {
    const w = x.write;
    if (typeof w === 'string') return { length, write: w };
    if (w && typeof w === 'object' && typeof w.html === 'string' && typeof w.text === 'string') return { length, write: { html: w.html, text: w.text } };
    return null;
  }
  if ('block' in x && BLOCK_KINDS.includes(x.block)) return { length, block: x.block };
  if (x.exit === true) return { length, exit: true };
  return null;
}
