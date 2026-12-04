/**
 * 화면 색 (공개 프로토콜). 아카커맨드와 이어진 스크립트가 사이트 위에 띄우는 화면이 모두 같은 색을 쓰게, 색 변수를 여기 한 곳에서 정한다.
 * 화면은 Shadow DOM의 스타일 맨 앞에 붙인다: `<style>${THEME_CSS}${css}</style>`.
 * - 밝은 값은 `:host`, 어두운 값은 `:host([data-theme='dark'])`. 호스트의 data-theme은 화면을 열 때 client.isDark()로 정하고,
 *   열려 있는 동안은 아카커맨드가 hostAttribute가 달린 호스트를 사이트 테마에 맞춰 바꿔 준다.
 * - `all: initial`(사이트 CSS를 물려받지 않게)과 `color-scheme`(스크롤바 등 브라우저가 그리는 부분)도 여기서 둔다.
 *   all: initial은 color-scheme을 되돌리므로 화면 CSS의 :host에는 all을 다시 쓰지 않는다. 그래서 글꼴·글자색은 화면이 자기 상자에 정한다.
 * - 새 색이 필요하면 화면에 값을 직접 쓰지 말고 여기에 밝은 값·어두운 값을 함께 더한다. 이름이 같은 변수는 어느 화면에서나 같은 값이다.
 *
 * | 변수 | 쓰는 곳 |
 * | --- | --- |
 * | --acc-bg / --acc-fg | 대화상자·플로팅 목록의 배경·글자 |
 * | --acc-sub | 설명·안내문·흐린 글자 |
 * | --acc-border | 테두리·구분선 |
 * | --acc-field | 입력 필드·고르기 항목·kbd의 바탕 |
 * | --acc-side | 설정 화면 왼쪽 목록의 바탕 |
 * | --acc-hover | 마우스를 올리거나 포커스한 항목의 바탕 |
 * | --acc-active | 강조(지금 고른 것·포커스한 항목의 테두리·✓) |
 * | --acc-active-fg | --acc-active 바탕 위의 글자 (주 버튼) |
 * | --acc-chip | 후보 줄의 칩(맞은 별명 등) 바탕 |
 * | --acc-on / --acc-track | 켜짐 표시·스위치 / 꺼진 스위치의 바탕 |
 * | --acc-warn | 경고 안내문 |
 * | --acc-bubble / --acc-bubble-fg | 대화문 에디터의 대사 칸 (글에 들어가는 말풍선과 같은 반투명 파랑 / --acc-fg) |
 * | --acc-dim | 대화상자 뒤를 어둡게 |
 * | --acc-shadow / --acc-shadow-float | 대화상자의 그림자 / 커서 아래 플로팅 목록(피커)의 옅은 그림자 |
 */
export const THEME_CSS = `
:host {
  all: initial;
  color-scheme: light;
  --acc-bg: #fff;
  --acc-fg: #222;
  --acc-sub: #6b6b6b;
  --acc-border: #d0d0d0;
  --acc-field: #fafafa;
  --acc-side: #f6f7f9;
  --acc-hover: #eef2ff;
  --acc-active: #3d5afe;
  --acc-active-fg: #fff;
  --acc-chip: #eef0f4;
  --acc-on: #2e7d32;
  --acc-track: #c4c4c4;
  --acc-warn: #c62828;
  --acc-bubble: rgba(66, 133, 244, 0.18);
  --acc-bubble-fg: var(--acc-fg);
  --acc-dim: rgb(0 0 0 / 35%);
  --acc-shadow: 0 10px 40px rgb(0 0 0 / 25%);
  --acc-shadow-float: 0 6px 24px rgb(0 0 0 / 18%);
}
:host([data-theme='dark']) {
  color-scheme: dark;
  --acc-bg: #2a2a2e;
  --acc-fg: #eee;
  --acc-sub: #aaa;
  --acc-border: #48484f;
  --acc-field: #232327;
  --acc-side: #232327;
  --acc-hover: #3a3f55;
  --acc-active: #8c9eff;
  --acc-active-fg: #15172a;
  --acc-chip: #3a3a40;
  --acc-on: #81c784;
  --acc-track: #5a5a62;
  --acc-warn: #ef9a9a;
  --acc-dim: rgb(0 0 0 / 55%);
  --acc-shadow: 0 10px 40px rgb(0 0 0 / 60%);
  --acc-shadow-float: 0 6px 24px rgb(0 0 0 / 50%);
}
`;

/**
 * 안내 카드의 모양 (공개 프로토콜). 아카커맨드가 그리는 라이브러리 안내(command/library-notice.js)와
 * 클라이언트가 그리는 버전 불일치 안내(notice.js)가 같은 카드로 보이게 여기 한 곳에 둔다. THEME_CSS 뒤에 붙인다.
 *
 * ```html
 * <section class="box" role="alert">
 *   <header><span class="icon">…</span><strong class="title">…</strong><button class="close">…</button></header>
 *   <ul class="lines">
 *     <li><span class="dot [warn]"></span><span class="name">스크립트</span>
 *       <span class="issues"><span class="issue" data-key="…"><span>할 일</span><button class="install small">설치</button></span>…</span>
 *     </li>
 *   </ul>
 *   <footer><button class="never">다시 보지 않기</button></footer>
 * </section>
 * ```
 * z-index는 그리는 쪽이 `.box`에 정한다.
 */
export const NOTICE_CSS = `
.box {
  position: fixed; left: 50%; bottom: 16px; translate: -50% 0;
  width: min(460px, calc(100vw - 32px)); box-sizing: border-box; overflow: hidden;
  border-radius: 12px; border: 1px solid var(--acc-border);
  background: var(--acc-bg); color: var(--acc-fg); font: 13px/1.5 system-ui, sans-serif; box-shadow: var(--acc-shadow);
  animation: acc-notice-enter 500ms cubic-bezier(.2, .8, .2, 1);
}
@keyframes acc-notice-enter { from { opacity: 0; transform: translateY(12px); } }
@media (prefers-reduced-motion: reduce) { .box { animation: none; } }
svg { width: 18px; height: 18px; display: block; }
header { display: flex; align-items: center; gap: 10px; padding: 10px 8px 8px 16px; }
.icon { color: var(--acc-active); }
.title { flex: 1; min-width: 0; font-size: 14px; font-weight: 600; }
.lines { list-style: none; margin: 0; padding: 0 16px; }
li { display: flex; align-items: flex-start; gap: 10px; padding: 8px 0; border-top: 1px solid var(--acc-border); }
.dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; margin-top: 7px; background: var(--acc-active); }
.dot.warn { background: var(--acc-warn); }
.name { font-weight: 500; flex-shrink: 0; }
.issues { flex: 1; min-width: 0; display: grid; gap: 4px; justify-items: end; }
.issue { display: flex; align-items: center; gap: 8px; min-height: 21px; color: var(--acc-sub); font-size: 12px; text-align: right; }
footer {
  display: flex; align-items: center; justify-content: flex-end; gap: 4px; padding: 8px 12px 8px 16px;
  background: var(--acc-field); border-top: 1px solid var(--acc-border);
}
button { font: inherit; color: inherit; cursor: pointer; border: 0; background: none; outline: none; border-radius: 6px; }
.never { padding: 5px 10px; color: var(--acc-sub); }
.close { width: 28px; height: 28px; display: grid; place-items: center; padding: 0; color: var(--acc-sub); flex-shrink: 0; }
.never:hover, .never:focus-visible, .close:hover, .close:focus-visible { background: var(--acc-hover); color: var(--acc-fg); }
.small { padding: 1px 9px; font-size: 12px; color: var(--acc-fg); border: 1px solid var(--acc-border); flex-shrink: 0; }
.small:hover, .small:focus-visible { border-color: var(--acc-active); background: var(--acc-hover); }
.primary { padding: 5px 14px; background: var(--acc-active); color: var(--acc-active-fg); font-weight: 600; }
.primary:hover, .primary:focus-visible { filter: brightness(1.1); box-shadow: 0 0 0 2px var(--acc-bg), 0 0 0 4px var(--acc-active); }
`;

/** 안내 카드의 아이콘 (stroke SVG 글자) */
export const NOTICE_ICONS = {
  terminal:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 17l6-5-6-5"/><path d="M12 19h8"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

export { KEY_HINT_CSS, renderKeyHint } from './key-hint.js';
export { stopKeyLeaks } from './key-leaks.js';
