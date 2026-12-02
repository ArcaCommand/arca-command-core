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
 * | --aha-bg / --aha-fg | 대화상자·플로팅 목록의 배경·글자 |
 * | --aha-sub | 설명·안내문·흐린 글자 |
 * | --aha-border | 테두리·구분선 |
 * | --aha-field | 입력 필드·고르기 항목·kbd의 바탕 |
 * | --aha-side | 설정 화면 왼쪽 목록의 바탕 |
 * | --aha-hover | 마우스를 올리거나 포커스한 항목의 바탕 |
 * | --aha-active | 강조(지금 고른 것·포커스한 항목의 테두리·✓) |
 * | --aha-active-fg | --aha-active 바탕 위의 글자 (주 버튼) |
 * | --aha-chip | 후보 줄의 칩(맞은 별명 등) 바탕 |
 * | --aha-on / --aha-track | 켜짐 표시·스위치 / 꺼진 스위치의 바탕 |
 * | --aha-warn | 경고 안내문 |
 * | --aha-bubble / --aha-bubble-fg | 대화문 에디터의 대사 칸 (글에 들어가는 말풍선과 같은 반투명 파랑 / --aha-fg) |
 * | --aha-dim | 대화상자 뒤를 어둡게 |
 * | --aha-shadow / --aha-shadow-float | 대화상자의 그림자 / 커서 아래 플로팅 목록(피커)의 옅은 그림자 |
 */
export const THEME_CSS = `
:host {
  all: initial;
  color-scheme: light;
  --aha-bg: #fff;
  --aha-fg: #222;
  --aha-sub: #6b6b6b;
  --aha-border: #d0d0d0;
  --aha-field: #fafafa;
  --aha-side: #f6f7f9;
  --aha-hover: #eef2ff;
  --aha-active: #3d5afe;
  --aha-active-fg: #fff;
  --aha-chip: #eef0f4;
  --aha-on: #2e7d32;
  --aha-track: #c4c4c4;
  --aha-warn: #c62828;
  --aha-bubble: rgba(66, 133, 244, 0.18);
  --aha-bubble-fg: var(--aha-fg);
  --aha-dim: rgb(0 0 0 / 35%);
  --aha-shadow: 0 10px 40px rgb(0 0 0 / 25%);
  --aha-shadow-float: 0 6px 24px rgb(0 0 0 / 18%);
}
:host([data-theme='dark']) {
  color-scheme: dark;
  --aha-bg: #2a2a2e;
  --aha-fg: #eee;
  --aha-sub: #aaa;
  --aha-border: #48484f;
  --aha-field: #232327;
  --aha-side: #232327;
  --aha-hover: #3a3f55;
  --aha-active: #8c9eff;
  --aha-active-fg: #15172a;
  --aha-chip: #3a3a40;
  --aha-on: #81c784;
  --aha-track: #5a5a62;
  --aha-warn: #ef9a9a;
  --aha-dim: rgb(0 0 0 / 55%);
  --aha-shadow: 0 10px 40px rgb(0 0 0 / 60%);
  --aha-shadow-float: 0 6px 24px rgb(0 0 0 / 50%);
}
`;
