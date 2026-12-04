# 화면(UI) 규칙

[AGENTS.md](../AGENTS.md)의 UI 구현 상세 규칙이다. 사이트 위에 띄우는 화면(명령어 팔레트·피커·설정 화면·토스트, 다른 스크립트의 대화문 에디터 등)을 만들거나 고칠 때 이 문서를 따른다.

아카커맨드를 쓰는 스크립트가 모두 같은 규칙을 따르고, 다른 저장소의 지침(`AGENT.md` 등)에도 같은 절이 있다(이 저장소의 것이 원본). 새 화면은 처음부터 따르고, 기존 화면은 고칠 때 맞춘다.

## Shadow DOM · 키 격리

- 사이트 위에 띄우는 UI(팝업 등)는 Shadow DOM 안에 만들고, 스타일은 `import css from './style.css?inline'`로 문자열을 받아 그 안에 넣는다.
- 호스트에는 반드시 `stopKeyLeaks(host, onKeyDown)`를 건다. **`arca-command-client`의 것 한 곳만** 쓴다(`packages/arca-command-client/src/key-leaks.js`. 아카커맨드는 `arca-command-client/theme`에서, 기능 쪽은 `arca-command-client`에서 가져온다). `platform/`에 복사본을 두지 않는다.
- 이 헬퍼는 `keydown`·`keyup`·`keypress`를 window capture에서 끊는다. 대신 이벤트가 안쪽 요소까지 내려가지 않으므로 **Shadow DOM 안 요소에 keydown 핸들러를 붙이지 말고** `onKeyDown`에서 `e.composedPath()[0]`로 대상을 구분해 처리한다. 버린 뒤에는 돌려받은 함수를 호출해 핸들러를 뗀다.

## 색·글꼴

- 색은 `--acc-*` 변수로만 쓴다. 변수의 밝은 값·어두운 값은 **`arca-command-client`의 `THEME_CSS`(`packages/arca-command-client/src/theme.js`) 한 곳에만** 두고, 화면은 Shadow DOM 스타일 맨 앞에 붙인다(`<style>${THEME_CSS}${css}</style>`. 아카커맨드는 `arca-command-client/theme`에서, 기능 쪽은 `arca-command-client`에서 가져온다). 화면 CSS의 `:host`에는 색 변수·`all`·`color-scheme`을 다시 쓰지 않고, 색이 아닌 값(피커의 `--acc-cols` 등)만 둔다. 호스트의 `data-theme`은 **열 때마다** 정한다: 기능의 화면은 `client.isDark()`, 아카커맨드의 화면은 `isDarkPage()`(`site/theme.js`). 열려 있는 동안의 변경은 아카커맨드(`host.js`)가 호출한 `followSiteTheme()`이 공개 속성(`data-arca-command`)이 달린 호스트를 모두 찾아 바꾸므로, 호스트에는 반드시 이 속성을 단다(기능은 `client.hostAttribute`로 단다. 화면이 따로 감시하지 않는다). 명령어 엔진의 화면은 엔진의 `createHost`·`applyHostTheme`(`command/config.js`)로 같은 일을 하고, 속성 이름과 `isDark`는 `host.js`가 `startCommands`로 넘긴다.
- 그래서 이름이 같은 변수는 어느 스크립트의 화면에서나 같은 값이다. 쓰임이 다르면 값을 바꾸지 말고 변수를 나눈다(예: 대화상자 `--acc-shadow`, 플로팅 목록 `--acc-shadow-float`).

  | 변수 | 쓰는 곳 |
  | --- | --- |
  | `--acc-bg` / `--acc-fg` | 대화상자·플로팅 목록의 배경·텍스트 |
  | `--acc-sub` | 설명·안내문·흐린 텍스트 |
  | `--acc-border` | 테두리·구분선 |
  | `--acc-field` | 입력 필드·선택 항목·`kbd`의 바탕 |
  | `--acc-side` | 설정 화면 왼쪽 목록의 바탕 |
  | `--acc-hover` | 마우스를 올리거나 포커스한 항목의 바탕 |
  | `--acc-active` | 강조(지금 고른 것·포커스한 항목의 테두리·✓) |
  | `--acc-active-fg` | `--acc-active` 바탕 위의 글자(주 버튼) |
  | `--acc-chip` | 후보 줄의 칩(맞은 별명 등) 바탕 |
  | `--acc-on` / `--acc-track` | 켜짐 표시·스위치 / 꺼진 스위치의 바탕 |
  | `--acc-warn` | 경고 안내문 |
  | `--acc-dim` | 대화상자 뒤를 어둡게 |
  | `--acc-shadow` / `--acc-shadow-float` | 대화상자의 그림자 / 커서 아래 플로팅 목록(피커)의 옅은 그림자 |
  | `--acc-bubble` / `--acc-bubble-fg` | 대화문 에디터의 대사 필드 (글에 들어가는 말풍선과 같은 반투명 파랑 / `--acc-fg`) |

- 사이트 테마 판별은 `isDarkPage()` 한 곳에서만 한다(`<html>`의 `theme-dark`·`theme-light` 클래스를 먼저 보고, 없으면 배경 밝기). 기능 쪽은 그 결과를 `client.isDark()`로 받는다(아카커맨드가 바뀔 때마다 알린다). 화면이 `prefers-color-scheme`이나 사이트 클래스를 직접 보지 않는다.
- `all: initial`과 `color-scheme`(밝게·어둡게)도 `THEME_CSS`가 정한다. `all`은 `color-scheme`을 되돌리므로 화면 CSS에서 `:host`에 `all`을 다시 쓰지 않는다.
- 사이트 테마를 알 수 없는 화면(클라이언트가 그리는 안내 카드: 아카커맨드가 없거나 프로토콜이 달라 이어지지 않을 때)은 색을 직접 쓰지 않고 호스트에 `data-theme="dark"`를 고정으로 달아 어두운 값을 쓴다. 아카커맨드가 그리는 라이브러리 안내 카드는 사이트 테마를 따른다.
- 새 색이 필요하면 값을 직접 쓰지 말고 `THEME_CSS`에 변수를 더하고, 어두운 값도 함께 정한다. placeholder 같은 작은 곳도 고정 색 대신 변수(`--acc-sub` 등)를 쓴다.
- **글에 넣는 내용**(대화문 표처럼 본문에 저장되는 HTML)은 보는 사람의 사이트 테마를 알 수 없고 저장 뒤에는 inline style만 남는다. 그래서 글자색을 정하지 않아 사이트 글자색을 따르게 하고, 배경은 반투명(`rgba(…)`)으로 두어 페이지 배경이 비치게 하며, 흐린 텍스트는 색 대신 `opacity`로 옅게 한다. 에디터 안의 미리보기·입력 필드도 같은 값을 써서 쓸 때와 넣은 뒤의 모양을 맞춘다.
- `:host`는 `all: initial`이라 글꼴·색이 물려받아지지 않는다. 대화상자 밖(backdrop 바로 아래 등)에 따로 띄우는 요소는 `font: 13px/1.4 system-ui, sans-serif`와 `color`를 직접 정한다.

## 포커스·강조

- 누를 수 있는 것은 `:hover`와 `:focus-visible`을 같은 모양(`border-color: var(--acc-active)` 또는 `--acc-border`, `background: var(--acc-hover)`, `outline: none`)으로 둔다.
- 목록에서 지금 값은 `aria-selected='true'`로 표시하고 `--acc-active` 글자색(필요하면 ✓)으로 보인다.
- 따로 숨어 있다 나타나는 작은 아이콘 버튼(✎ 등)보다 **보이는 것 자체를 누르게** 한다(예: 대화문 줄의 이모지를 누르면 멤버 선택, 이름을 누르면 이름 고치기). 그 요소는 `button`으로 만들어 키보드로도 닿게 한다.

## 키보드

- 마우스로 되는 것은 모두 키보드로도 된다. 목록·메뉴를 열면 포커스를 그 안(지금 값, 없으면 첫 항목)에 두고, 닫으면 연 자리(대사 필드 등)로 돌려준다.
- 버튼의 Enter·Space는 `onKeyDown`에서 직접 `click()`한다. `stopKeyLeaks`가 window에서 키 이벤트를 끊으면 Firefox는 버튼의 기본 동작을 실행하지 않기 때문이다.
- 고르는 목록(새로 만들지 고칠지 선택, 줄의 멤버 목록 등)의 키는 같게 둔다: ↑↓·Tab으로 옮기고 끝에서 반대쪽 끝으로 돌며, Enter·Space로 고르고, 숫자 1~9로 그 번째를 바로 고르며, Esc·바깥 클릭으로 닫는다. 숫자로 고를 수 있으면 항목에 그 번호를 보인다.
- 대화상자가 열린 동안 Tab은 대화상자 안에서만 돈다(밖의 사이트 요소로 포커스가 나가지 않게).
- Esc는 **가장 안쪽에 열린 것부터** 하나씩 닫는다(메뉴 → 이름 고치기 필드 → 피커 → 대화상자). 고친 내용이 있는 대화상자는 Esc를 한 번 더 눌러야 닫히고, 그때 안내문에 경고를 보인다. 닫으면 커서를 명령어 뒤로 돌려준다.
- 입력 필드의 평소 키(←→, Shift+Enter 줄바꿈 등)는 그대로 두고, 화면 전용 동작은 수정 키 조합이나 기능 키에 둔다(예: Shift+←→ 멤버 바꾸기, F2 이름 고치기, F3 목록 열기). Tab·Shift+Tab은 필드 사이 이동으로만 쓰고 값을 바꾸는 데 쓰지 않는다. 처음·마지막 필드에서는 화면 밖으로 나가지 않게 그 자리에 둔다.
- 브라우저 기본 동작이 있는 키(F3 찾기 등)를 쓰면 `preventDefault()`한다. 한글 조합 중인 키(`e.isComposing`, `keyCode === 229`)는 처리하지 않는다(필요하면 `platform/ime-keys.js`).
- Ctrl+Enter는 어느 단계에서든 "넣기·다음"처럼 그 화면의 주 동작이다.

## 안내문

- 대화상자 아래 안내문(`.hint`)에는 **그 단계에서 쓸 수 있는 키**를 `<kbd>` 키 모양 + 짧은 설명으로 보인다. 단계가 바뀌면 안내문도 바꾼다. 키가 많으면 버튼 옆이 아니라 버튼 위 한 줄로 따로 둔다.
- 키 안내는 직접 그리지 않고 **`arca-command-client`의 `renderKeyHint(el, hint, { compact })`와 `KEY_HINT_CSS`** 한 곳으로 그린다(`packages/arca-command-client/src/key-hint.js`. 아카커맨드는 `arca-command-client/theme`에서, 기능 쪽은 `arca-command-client`에서 가져온다). `KEY_HINT_CSS`는 `THEME_CSS` 뒤에 붙인다.
  - `hint`는 `[키, 설명]` 목록이나 글자(`'↑↓ 고르기 · Enter 실행 · Esc 닫기'`)다. `Ctrl+Enter`(함께)·`Tab·↑↓`(둘 중 하나)는 키마다 나눠 그리고, 묶음 사이는 ` · ` 대신 간격으로 띄운다(구분 글자는 숨길 뿐이라 textContent는 그대로).
  - 키 모양은 테두리, 아래 테두리 2px, `--acc-field` 바탕, 안내문 글자 크기를 따른다. 좁은 곳(inline 피커)은 `compact`로 키 이름 대신 기호(↵ ⇥ ⌫ esc)를 보인다.
  - 명령어 팔레트·피커의 상태 표시줄도 이것으로 그린다. 그래서 명령어의 `usage`·suggest의 `{ hint }`도 같은 키 이름(`Enter`, `Tab`, `Esc`, `Ctrl+Enter`, `↑↓` 등)으로 쓰면 같은 모양이 된다.
- 키를 바꾸면 안내문과 파일 헤더 주석을 함께 고친다.

## 목록·피커를 리렌더할 때

- 항목을 고르거나 빼서 목록을 리렌더해도 **스크롤·포커스·강조를 그대로 둔다.** 리렌더 전 `scrollTop`을 저장했다 되돌리고, 강조만 되살릴 때는 `setActive(i, false)`처럼 스크롤을 옮기지 않는다. 검색해서 고른 경우만 처음 목록으로 돌아간다.
- 여러 개를 차례로 고르는 목록은 고른 뒤에도 닫지 않고 검색어만 비우며, 이미 고른 것은 목록에서 빼고, 커서를 고른 것의 다음 항목(마지막이면 이전)에 둔다.
- 피커를 띄운 쪽 화면을 누르는 동안 피커를 닫지 않아야 하면 피커(`command/ui/picker`)의 `keepOpen(path)`를 쓴다. 누른 요소가 리렌더되어 사라지면 포커스가 갈 곳을 잃으므로, 그 `mousedown`은 `preventDefault()`해 포커스를 검색창에 남긴다.
- 플로팅 피커·목록의 위치는 **열 때 정하고**, 내용이 늘어도 따라 움직이지 않는다. 그 위 영역(고른 멤버 칩 등)은 높이를 정해 두고 넘치면 안에서 스크롤하며, 새로 더한 것이 보이게 끝으로 내린다.
- 작은 메뉴는 대화상자에 잘리지 않게 `position: fixed`로 누른 요소 바로 아래(공간이 없으면 위)에 띄우고, 화면 가장자리를 넘지 않게 맞춘다.
