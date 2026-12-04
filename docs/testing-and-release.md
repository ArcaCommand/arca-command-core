# 빌드 · 배포 · 테스트 · 다중 세션 상세

[AGENTS.md](../AGENTS.md)의 빌드, 배포, 테스트(유닛·브라우저), 디버그 게이트, 다중 세션 워크트리/브라우저 락 상세 규칙이다.

## 빌드 구조

- 패키지 관리자는 **pnpm**이다(루트 `package.json`의 `packageManager`, 워크스페이스는 `pnpm-workspace.yaml`). `npm install`은 쓰지 않는다(`package-lock.json`이 다시 생긴다).
  - 스크립트는 `pnpm <스크립트> [인자]`로 실행한다. pnpm은 `--`를 스크립트에 그대로 넘기므로 `npm run`처럼 `--`를 붙이지 않는다.
  - 한 패키지만 다룰 때는 `pnpm --filter <패키지> <스크립트>`(예: `pnpm --filter arca-command-core build`).
  - 패키지에 딸린 실행 파일은 `npx` 대신 `pnpm exec`로 실행한다.
  - 아카커맨드는 `arca-command-client`를 `workspace:*`로 받고, `vite`·`vite-plugin-monkey`를 devDependencies로 둔다. 루트에는 테스트 도구만 둔다.
- 번들러: Vite + `vite-plugin-monkey`. `packages/arca-command-core`에 `vite.config.js`·`userscript.meta.js`·`jsconfig.json`이 있고 진입점은 `src/main.js`다. CSS는 JS에서 import하면 빌드 시 스크립트에 함께 묶인다.
- 유저스크립트 헤더(`==UserScript==`)는 `userscript.meta.js`에서 정의하고 `vite.config.js`가 플러그인에 넘긴다. 메타데이터를 바꿀 때는 `userscript.meta.js`만 고친다.
  - `@updateURL`·`@downloadURL`은 배포 빌드에만 넣는다(최신 Release의 `ArcaCommand.meta.js`·`ArcaCommand.user.js`). 디버그 빌드·개발 서버로 설치한 것이 배포본으로 바뀌지 않게 하기 위해서다. 배포 빌드는 `metaFileName`으로 `ArcaCommand.meta.js`도 만든다.
- `@grant`는 `autoGrant`가 코드에서 쓴 `GM_*` API를 찾아 자동으로 채운다. 직접 나열하지 않는다.
  - `GM_*`는 전역으로 쓰지 않고 `import { GM_getValue } from '$';`로 가져온다.
  - GM 저장소에 값을 두게 되면 `GM_getValue`를 직접 호출하지 않고 기능 쪽 스크립트의 `platform/storage.js`(`createStore('<id>')`, 키 `<id>:<키>`)를 복사해 쓴다. GM 저장소는 스크립트마다 따로다.
- 빌드 상수는 `define`으로 주입된다: `__BUILD_VERSION__`, `__DEBUG_BUILD__`, `__REPO_URL__`(저장소 주소, `userscript.meta.js`의 `REPO`). 사용하는 파일 맨 위에 `/* global __BUILD_VERSION__, __DEBUG_BUILD__ */`처럼 쓰는 것만 선언한다.
- 버전은 `packages/arca-command-core/package.json` 버전을 그대로 쓴다(빌드 시각 등을 붙이지 않는다). 올리는 시점은 작업 방식의 버전 규칙을 따른다.
- 빌드 대상: `chrome117`, `firefox130`. 이보다 새로운 문법·API는 쓰지 않는다.
- 두 빌드 파일이 서로 지우지 않도록 `emptyOutDir: false`를 유지한다.

| 명령 | 결과 |
| --- | --- |
| `pnpm dev` | 아카커맨드 개발 서버(3200). **사용자가 직접 띄우는 서버**. 테스트 클라이언트는 `pnpm --filter arca-command-test dev`(A, 3230)·`dev:b`(B, 3231). 디버그 빌드로 동작. 브라우저를 띄우지 않는다(`server.open: false`) |
| `pnpm dev:test` | **자동화 테스트용** 개발 서버. `tools/scripts.mjs`의 스크립트(아카커맨드·테스트 클라이언트 A·B, 적어 둔 다른 저장소 스크립트)의 서버를 3201부터 빈 포트(사용자 포트는 건너뜀)에 띄우고 포트를 `node_modules/.cache/acc-dev-test.json`에 적는다(`tools/dev-test.mjs`). 하나가 끝나면 모두 내린다. `status`·`stop`(`pnpm dev:test:stop`) |
| `pnpm build` | 배포 빌드 → `packages/arca-command-core/dist/ArcaCommand.user.js`·`ArcaCommand.meta.js` |
| `pnpm build:debug` | 디버그 빌드 → `packages/arca-command-core/dist/ArcaCommand.debug.user.js` |
| `pnpm test` | 유닛 테스트. `pnpm test:watch`는 고칠 때마다 다시 돌린다 |

## 배포

- GitHub Actions(`.github/workflows/release.yml`)가 `main`에 올라올 때마다 `packages/arca-command-core/package.json`의 버전을 보고, 그 버전의 Release(태그 `v<버전>`)가 없으면 빌드해 Release를 만든다. 올리는 파일은 `ArcaCommand.user.js`·`ArcaCommand.meta.js`·`LICENSE`다. 이미 있으면 아무것도 하지 않는다.
- 사용자는 `https://github.com/ArcaCommand/arca-command-core/releases/latest/download/<파일>`로 설치·업데이트한다. 그래서 새 Release가 곧 최신 버전이 된다. Release를 손으로 만들거나 지우지 않는다.
- `arca-command-client`는 `.github/workflows/publish-client.yml`이 `main`에 그 패키지가 바뀌어 올라올 때 `packages/arca-command-client/package.json`의 버전을 보고, npm에 그 버전이 없으면 올린다. 버전에 `-`가 들어가면(`0.2.0-beta.1`) `latest`가 아니라 `next` 태그로 올린다.
  - 인증은 npm의 Trusted Publisher(OIDC)로 하고 토큰을 두지 않는다. npm 패키지 설정에 등록한 워크플로 파일 이름과 같아야 하므로 `publish-client.yml`의 이름을 바꾸면 npm 쪽 설정도 바꾼다.
- `create-arca-command`도 같은 방식으로 `.github/workflows/publish-create.yml`이 `packages/create-arca-command/package.json`의 버전을 보고 npm에 올린다. Trusted Publisher는 npm에 이미 있는 패키지에만 등록할 수 있으므로 첫 버전만 사용자가 손으로 올린 뒤 등록한다.
  - `arca-command-client` 버전을 올리면 `packages/create-arca-command/src/generate.js`의 `VERSIONS['arca-command-client']`도 같은 커밋에서 올리고, 템플릿이 바뀌었으면 `create-arca-command` 버전도 올린다.
  - 템플릿을 고치면 유닛 테스트(`packages/create-arca-command/test/`) 말고도, 만든 프로젝트를 실제로 설치·`test`·`build`해 본다(pnpm·npm). 화면 예제를 고쳤으면 만든 프로젝트를 `tools/siblings.local.json`에 적고 헤더에 하네스 주소(`include`)를 잠깐 더해 하네스에서 확인한다(템플릿에는 넣지 않는다).
  - 손으로 `npm publish`하지 않는다. 같은 버전은 다시 올릴 수 없다.
  - 메시지 프로토콜을 하위 호환되지 않게 바꾸면(`PROTOCOL`을 올리면) major(0.x 동안은 minor)를 올린다.
- 배포 시점은 사용자가 정한다.

## 테스트 클라이언트 (`packages/test-client`)

아카커맨드를 다른 저장소 없이 테스트하려고 둔 클라이언트 스크립트다. 배포하지 않고(`pnpm build`에도 들지 않는다), 테스트 서버로 테스트 브라우저에만 설치한다.

- 기능 쪽 스크립트와 같은 구조(`main.js`·`client.js`·`commands/`·`common/`·`library/`, 메뉴·안내 배너·디버그 게이트)를 가진다. 설정 값은 `client.js`가 `createClient`에 넘긴 `storage`(GM 저장소)에 클라이언트가 저장한다. 변형(A·B)은 `vite.config.js`·`vite.config.b.js`(공통 `vite.shared.js`)의 `__TEST_VARIANT__`로 나뉘고, 이름·id·로그 접두어는 `src/variant.js`에 있다.
- A의 명령어는 `arca-command-client`의 기능을 하나 이상씩 쓴다: `/tlist`(목록·옵션·별명·Ctrl+Enter·팔레트 run·세부 설정), `/tgrid`(그리드·그룹·후보 이미지·두 번째 단계), `/tasync`(힌트·Promise 후보·refresh), `/tresult`(write·remove·open·Promise 결과), `/ttarget`(target·insertHtml·saveUndo), `/tpanel`(기능의 화면·THEME_CSS·테마 따라가기·키 안내 renderKeyHint), `/tupload`(upload·진행 토스트), `/thost`(toast·removeToast·openSettings·status·supports). 공통 설정 섹션 `common/test-module`(동작 버튼·세부 설정, 데이터는 `api.js`로 명령어가 가져다 씀)을 `createClient`의 `common`으로 넘긴다. `library/test-library.js`는 설정 항목 없이 라이브러리 `arca-command-test/calc`를 제공한다(`provide`. 디버그 빌드에서는 페이지의 `arca-command-test:library` 이벤트로 거두거나 다시 제공한다). B는 `/tb`와, A의 라이브러리를 쓰는 `/tbl`(`use`·`info.requires`)이다.
- **`arca-command-client`나 엔진에 기능(호스트 서비스·명령어 스펙·결과 값·설정 화면 항목 등)을 더하면 유닛 테스트를 먼저 더한다.** 그 기능이 사이트·입력 필드·화면에 닿으면(아래 "언제 브라우저 테스트까지 돌리나") 테스트 클라이언트에 그것을 쓰는 곳을 더하고 `tools/browser/command-check.mjs`에도 테스트를 더한다.
- 테스트 명령어 이름은 `t`로 시작한다. 기능 쪽 스크립트의 실제 명령어 이름을 쓰지 않는다.

## 유닛 테스트 (`packages/*/test/`)

브라우저 없이 Node에서 도는 Vitest 테스트다(`pnpm test`, 몇 초). 고칠 때마다 먼저 이것을 돌린다.

- 테스트 파일은 그 패키지의 `test/` 아래에 `src/`와 같은 폴더 구조로 `*.test.js`로 둔다. 설정은 루트 `vitest.config.js` 한 곳이다.
- 빌드 상수는 디버그 빌드 값으로 들어가고, `$`(GM API)는 메모리에 값을 두는 가짜 모듈(`tools/test/gm.js`, `gmReset()`)로 바뀐다.
- DOM이 필요한 파일만 맨 위에 `// @vitest-environment happy-dom`을 쓴다. happy-dom에는 레이아웃(`getBoundingClientRect`)이 없고 contenteditable의 선택 영역이 불완전하다.
- 메시지 왕복은 `test/command/bridge-harness.js`의 `useBridgeHarness()`로 호스트(`startBridge`)와 클라이언트(`createClient`)를 한 창에 띄워 테스트한다. 레지스트리는 진짜를, 설정 화면·라이브러리 안내 배너는 받은 것만 기록하는 가짜 모듈(`bridge-mocks.js`, `vi.mock`)을 쓴다. 페이지 스크립트가 보낼 날 메시지(사칭·다른 프로토콜 버전·옛 호스트)는 `h.raw`로 보낸다. 옛 아카커맨드는 브라우저 테스트처럼 페이지 localStorage(`arca-command:debug-hide-service`)로 모킹한다.
- 모듈 안에 상태가 있는 곳(레지스트리·`config.js`)은 테스트마다 `AbortController`로 등록을 거두거나 하네스의 `afterEach`가 정리한다. 테스트끼리 등록이 남지 않게 한다.
- 입력 필드 명령어는 `test/command/field-harness.js`의 `useFieldHarness()`로 댓글창(textarea)에 키와 `input` 이벤트(`insertText`)를 보내 엔진의 키 처리·직접 친 `/` 검사·피커를 그대로 돌린다. `type`·`press`는 한 틱을 기다린다(엔진은 `suggest` 결과를 Promise로 받아 그린다). happy-dom에 없는 `document.execCommand`는 `false`를 돌려주는 가짜로 두어 엔진의 대체 경로를 탄다. 본문(contenteditable)은 브라우저 테스트가 맡는다.
- 명령어 팔레트·설정 화면은 실제 모듈(`setupCommandPalette`·`setupSettings`·`registerSettings`)로 띄우고 섀도 루트의 DOM을 읽고 누른다. 키는 안쪽 요소에서 `composed: true`로 보낸다(`stopKeyLeaks`가 window capture에서 받는다).
- 클라이언트의 안내 배너(`arca-command-client`의 `notice.js`)는 `test/notice.test.js`가 상태를 바꿀 수 있는 가짜 클라이언트로 본다(대기 시간·닫기·다시 보지 않기·버전 불일치 줄). 배너 주인(판 비교)은 `compat.test.js`다.
- 사이트·DOM을 읽는 함수에서 판단하는 부분은 순수 함수로 나눠 테스트한다(예: `readFieldCommand` → `matchFieldCommand`).
- 테스트를 더했으면 그 테스트가 지키는 코드를 일부러 틀리게 바꿔 실패하는지 한 번 확인하고 되돌린다.

### 언제 브라우저 테스트까지 돌리나

- `AGENTS.md`·`docs/`만 고쳤으면 테스트를 돌리지 않는다.
- 명령어 엔진의 판단·프로토콜·브리지·설정 값 흐름만 고쳤으면 `pnpm test`와 `pnpm build`까지만 한다.
- 화면이 보이는 모양·위치(피커·팔레트·설정 화면·토스트의 CSS, Shadow DOM, `stopKeyLeaks`)만 고쳤으면 `pnpm browser:ui`(하네스의 ui 묶음, 몇 초)를 돌린다. 아카라이브 페이지에서만 생기는 모양(사이트 CSS와 겹침 등)이 걱정되면 smoke도 돌린다.
- 다음을 고쳤으면 `pnpm browser:test`(smoke, 몇 초)도 돌린다.
  - `site/`·`host.js`(아카라이브 페이지·에디터·업로드·테마)
  - 입력 필드의 커서·텍스트 바꾸기(`field/text-field.js`·`typed-slash.js`)·한글 조합(`platform/ime-keys.js`)
  - 유저스크립트 헤더·빌드 설정·Tampermonkey에 따라 달라지는 것(GM API, Firefox 샌드박스). 이때는 하네스 묶음(`pnpm browser:test harness`)도 돌린다.
- 고친 곳이 하네스 묶음(`basic`·`scenarios`·`library`)에만 있는 검사(샌드박스를 넘는 연결·라이브러리·안내 배너·실제 HMR)에 닿으면 그 묶음을 돌린다.
- 배포하려고 `main`에서 패키지 버전을 올릴 때는 그 전에 두 브라우저로 `pnpm browser:test all`(하네스 전부 + smoke, 1분 남짓)을 돌린다. 기능 브랜치를 `main`에 머지할 때는 위 기준대로만 돌린다.
- 브라우저 테스트에는 유닛 테스트가 확인하는 것(플래그 문법·버전 비교·라이브러리 호출의 오류·시간 초과·사칭 막기, 입력 필드(댓글창)·팔레트·설정 화면의 키와 그리기, 클라이언트 안내 배너의 판단 등)을 다시 넣지 않는다. 실제 레이아웃, Tampermonkey(샌드박스·실제 HMR), `host.js`가 연결하는 것, 아카라이브 페이지(본문 에디터·업로드·테마)만 넣는다.
- 하네스에서 볼 수 있는 것은 하네스 묶음에 넣고, smoke에는 사이트가 바뀌면 깨지는 것(주입·사이트 테마 읽기·에디터·업로드·선택자)만 넣는다. 아카라이브 조회를 줄이기 위해서다.
- 브라우저 테스트는 고정 시간을 기다리지 않고 `until`·`settled`로 조건(로그·DOM)을 기다린다. 안내 배너가 뜨지 않는 것을 볼 때만 배너의 대기 시간만큼 기다린다.

## 브라우저 테스트 (`tools/browser/`)

유닛 테스트로 확인할 수 없는 것(위 "언제 브라우저 테스트까지 돌리나")은 실제 브라우저에서 확인한다. Tampermonkey를 설치해 둔 **이 프로젝트 전용 프로필**의 Chrome·Firefox를 puppeteer-core로 조작한다. 테스트는 모두 `tools/browser/command-check.mjs` 하나에 묶음으로 있다.

### 하네스 페이지 (`ui`·`basic`·`scenarios`·`library`)

아카라이브 대신 로컬 빈 페이지에서 도는 묶음이다. 사이트에 가지 않으므로 봇 검사·사이트 쓰기 걱정이 없다.

- `tools/browser/harness.mjs`가 3250부터 빈 포트(사용자 포트는 건너뜀)에 작은 HTTP 서버를 띄워 `tools/browser/harness/`의 페이지를 내준다. 주소는 아카라이브 모양(`/b/acc-harness`: 글 목록, `/b/acc-harness/write`: 글쓰기)이라 아카커맨드의 페이지 종류 판별(`site/page.js`)이 그대로 맞는다. 하네스가 필요한 묶음을 돌릴 때만 띄우고 끝나면 내린다.
- **디버그 빌드(개발 서버 포함) 헤더에만** `@include http://127.0.0.1:*/b/acc-harness*`가 있다(아카커맨드 `userscript.meta.js`의 `HARNESS_INCLUDE`, 테스트 클라이언트 `vite.shared.js`). 그래서 테스트 프로필의 Tampermonkey가 하네스 페이지에도 세 스크립트를 실제로 주입한다: 실제 샌드박스(Firefox Xray)·GM API·스크립트별 저장소·개발 서버 HMR이 그대로다. 배포 빌드 헤더에는 없다(`test/userscript.meta.test.js`가 지킨다).
- 글쓰기 페이지에는 입력 필드 선택자(`site/fields.js`)에 맞춘 칸(댓글창 `textarea.reply-form-textarea`, 본문 `.fr-element`, 화면 아래쪽 칸)만 있고 실제 에디터(Froala, `window.editorCtx`)는 없다. 에디터에 닿는 것(`insertHtml`·업로드)은 smoke가 본다.
- 사이트 테마는 아카라이브처럼 `<html>`의 `theme-dark`·`theme-light`로 정한다. 페이지 쪽 document capture 키 핸들러가 화면 안에서 친 키를 `window.__harness.leaks`에 모은다(`stopKeyLeaks` 검사).
- 테스트 프로필의 다른 유저스크립트가 하네스 페이지에 주입될 수 있다. 하네스·테스트 서버 주소에서 온 콘솔 오류만 센다.
- `ui`: 팔레트가 가운데·입력창 포커스, 토스트 위치, 사이트 테마로 열고 열린 동안 따라가는지, 피커가 커서 아래·공간이 없으면 위로, 그리드가 가로로 놓이고 후보 이미지가 그려지는지, 설정 화면·드롭다운이 화면 안(좁은 창 포함, 가로 스크롤로 만든 칸은 빼고), 키 격리, 스크립트 오류. 후보는 브리지를 거쳐 늦게 오므로 위치는 `settled`로 자리 잡은 뒤 잰다.
- 시작 지연 장치·옛 아카커맨드 모킹 값(아래 "디버그 게이트")은 하네스 페이지의 localStorage에 둔다. 하네스 포트가 바뀌면 출처가 달라져 남은 값도 섞이지 않는다.

### 브라우저와 연결

- 프로필(브라우저 데이터)은 저장소 밖 `~/.browser-test-profiles/arca-command-core/{chrome,firefox,downloads,locks}`에 있는 **이 저장소 전용**이다(`ACC_PROFILES` 환경 변수로 바꿀 수 있다). 도구 스크립트만 저장소에 둔다. 아카커맨드를 쓰는 다른 저장소(HololiveCommand·ImageUtilCommand)는 자기 프로필을 쓰므로, 이 프로필의 Tampermonkey에는 이 저장소의 스크립트만 둔다.
- 브라우저는 puppeteer.launch가 아니라 실행 파일을 직접 띄우고 디버그 포트로 붙는다(Chrome 9337, Firefox 9338). 프로필 폴더 이름과 포트는 `tools/scripts.mjs`의 `TEST_BROWSER` 한 곳에 있다. 다른 프로젝트의 테스트 브라우저(AfterClip 9333/9334, HololiveCommand·ImageUtilCommand 9335/9336)와 같이 떠 있어도 된다.
- 테스트 프로필은 **로컬 네트워크 접근 검사를 꺼 둔다**. 설정은 `chrome.mjs`·`firefox.mjs`에 있어 프로필을 새로 만들어도 다시 적용된다.
- **테스트 스크립트는 반드시 `withBrowser(async (browser) => { … })`로 붙는다.** `connect()`를 직접 호출하지 않는다. 이유는 두 가지다.
  - Firefox는 끊지 않은 죽은 연결이 세션을 잡아 다음 연결을 막는다. 막혔으면 `pnpm browser:firefox restart`.
  - 아래 사이트 쓰기 막기(`guardSiteWrites`)와 락이 `withBrowser`에서 걸린다.
- 탭은 `browser.newPage()` 대신 `profiles.mjs`의 `openPage(browser)`로 얻고, 다 쓰면 `releasePage(browser, page)`로 치운다.
- 페이지를 여는 테스트 스크립트는 탭을 만든 직후 `profiles.mjs`의 `handleDialogs(page)`를 호출한다. `confirm`·`prompt`는 **취소**로 닫는다. 확인을 눌러야 하는 테스트라면 그 스크립트에서 따로 처리한다. 닫은 창은 `[dialog:<종류>]`로 출력된다.
- 나가기 확인(`beforeunload`: 글쓰기 화면에 본문이 있을 때 새로 고침·이동을 막는 창)은 스크립트에서 따로 다루지 않는다. `withBrowser`가 연결한 동안 모든 탭에서 수락하고(`acceptLeavePrompts`), Firefox는 프로필 설정(`dom.disable_beforeunload`)으로 창을 아예 띄우지 않는다.

### 브라우저 닫기

- **테스트 스크립트는 브라우저를 닫지 않는다. 닫을지는 에이전트가 턴이 끝날 때 정한다.**
- `.claude/settings.json`의 Stop 훅(`tools/browser/turn-end.mjs`)이 턴 끝에 테스트 브라우저가 떠 있으면(다른 작업 폴더가 락을 잡은 것은 빼고) 한 번 종료를 막고 알린다. 꺼져 있으면 아무것도 하지 않는다.
- 사용자가 거들어야 하면(로그인·인증을 맡김, 화면을 보거나 조작해 달라고 함, 띄워 두라고 함) 그대로 두고 그 이유를 응답에 적는다. 그 밖에는 `pnpm browser:stop`으로 닫는다.
- 다른 작업 폴더가 락을 잡은 브라우저는 다루지 않는다("여러 세션이 동시에 작업할 때"의 테스트 브라우저 락).

### 테스트 서버와 스크립트 설치

- **자동화 테스트는 포트 3201부터 쓴다**. 테스트할 때는 `pnpm dev:test`를 백그라운드로 띄운다. 스크립트마다 서버가 빈 포트를 고르고(쓰이는 포트와 사용자 포트는 건너뜀), 테스트 도구(`profiles.mjs`의 `devPorts`)가 이 작업 폴더에서 띄운 포트를 읽어 쓴다. 테스트하는 스크립트 목록은 `tools/scripts.mjs` 한 곳에 있다(다른 저장소도 `tools/`는 같고 이 파일만 다르다).
- 아카커맨드는 이 저장소의 테스트 클라이언트만으로 테스트한다(다른 저장소가 없어도 된다). 다른 저장소의 스크립트도 함께 띄워 보려면 커밋하지 않는 `tools/siblings.local.json`에 `{ "<스크립트 id>": { "dir": "<패키지 폴더>", "name": "<이름>", "log": "[<로그 접두어>]" } }`로 적는다(상대 경로는 저장소 루트 기준, 그 폴더에 `pnpm install`이 되어 있어야 한다).
- 테스트 서버는 포트를 빈 순서대로 고르므로, 테스트 프로필에 다른 저장소의 테스트 서버로 설치한 개발 스크립트가 남아 있고 그것이 같은 포트를 가리키고 있으면 그 스크립트가 이 저장소의 코드를 받아 두 번 돈다. `browser:check`에서 같은 스크립트의 `로드됨`이 두 번 보이면 그쪽 스크립트를 Tampermonkey에서 끄거나 지운다.
- 테스트용 서버가 없으면 `browser:install`은 오류를 내고 멈춘다.
- 스크립트는 개발 서버 방식으로 설치한다: `pnpm dev:test`를 켠 채 `browser:install`을 한 번 실행하면 테스트 서버의 스크립트가 아카커맨드부터 차례로 설치되고(`--only=<id>`로 일부만), 이후에는 코드를 고치기만 하면 된다(Tampermonkey의 스크립트가 `http://127.0.0.1:<테스트 서버 포트>`의 모듈을 페이지에 주입한다). 페이지에 HMR이 연결돼 있어 `src/` 아래 JS·CSS를 고치면 **새로 고침 없이** 그 스크립트만 정리 후 다시 실행된다(`main.js`가 자기 자신을 수락). 아카커맨드가 다시 뜨면 다른 스크립트가 새 ready를 받고 등록을 다시 보낸다. 글쓰기 화면의 본문도 그대로 남는다.
- 다음 경우에는 **`browser:install`로 다시 설치한다.**
  - 테스트 서버를 다른 포트로 다시 띄웠을 때.
  - `userscript.meta.js`(헤더)나 `package.json` 버전이 바뀌었을 때(안 하면 `GM_*`가 `undefined`가 된다).

### 사이트 보호

- 글보기 화면을 테스트할 때는 **공지 글에 들어가지 않는다.** 목록에서 글을 고를 때는 공지 행(`a.vrow.notice`)을 뺀 `profiles.mjs`의 `articleLinkSelector(채널)`을 쓴다.
- 테스트할 채널은 도구에 고정하지 않는다. `profiles.mjs`의 `findTestChannel(page)`로 아카라이브 메인 페이지에서 가장 처음 보이는 채널을 찾아 쓴다.
- 테스트 브라우저로 아카라이브에 글·댓글을 쓰거나 추천하는 등 **사이트에 남는 동작은 하지 않는다.** 읽기·화면 확인만 한다.
  - 실수를 막는 장치: `withBrowser`가 연결하면 `profiles.mjs`의 `guardSiteWrites`가 모든 탭(새로 여는 탭 포함)에서 `arca.live`로 가는 GET·HEAD·OPTIONS가 아닌 요청(댓글·글 작성, 추천, 삭제 등)을 막고 `[blocked:<방식>] <주소>`로 출력한다.
  - 장치가 있어도 댓글창에서 Enter를 누르는 테스트는 조심한다. 글보기에서 `page.click('body')`로 포커스를 옮기면 가운데의 댓글창이 눌릴 수 있으므로, 명령어 팔레트를 열 때는 `document.activeElement.blur()` 뒤에 키를 보낸다.
- 일회성 확인 스크립트는 저장소가 아니라 작업용 임시 폴더에 두고, 다시 쓸 만한 것만 `tools/browser/`에 추가한다.

### 디버그 게이트 (테스트 모킹)

- 테스트에서 스크립트가 늦게 뜨거나 없는 것을 모킹할 때는 디버그 빌드의 `platform/debug-gate.js`(`debugGate(id)`, 페이지 localStorage `arca-command:debug-start:<id>`에 `'off'` 또는 ms)를 쓴다. 테스트가 끝나면 그 값을 지운다.
- 옛 아카커맨드는 디버그 빌드의 페이지 localStorage `arca-command:debug-hide-service`(숨길 호스트 서비스 이름, 쉼표로)로, 테스트 A가 제공하는 라이브러리 버전은 `arca-command:debug-lib-version:arca-command-test`로 모킹한다. 이것도 테스트가 끝나면 지운다.

### 브라우저 테스트 명령

| 명령 | 결과 |
| --- | --- |
| `pnpm browser:chrome start [url...]` | 테스트 Chrome 띄우기 (`status`: 탭·락, `stop`) |
| `pnpm browser:firefox start [url...]` | 테스트 Firefox 띄우기 (`status`: 탭·락, `stop`, `restart`) |
| `pnpm browser:install [--firefox] [--only=<id>,…]` | 테스트용 개발 서버(`dev:test`)의 스크립트를 Tampermonkey에 설치·업데이트 (아카커맨드 먼저). 다른 작업 폴더가 락을 잡고 있으면 하지 않는다 |
| `pnpm browser:ui [--firefox]` | `browser:test ui`와 같다. 하네스 페이지에서 화면의 레이아웃·테마·키 격리를 본다(몇 초) |
| `pnpm browser:test [--firefox] [smoke \| ui \| basic \| scenarios \| library \| harness \| all]` | 테스트 클라이언트로 아카커맨드를 테스트(`tools/browser/command-check.mjs`, 끝에 묶음마다 걸린 시간). **하네스**: ui(레이아웃·테마·키 격리·입력 변환), basic(두 스크립트가 샌드박스를 넘어 이어지는지(팔레트·`/thost`·라이브러리 호출)·새 버전 확인(`host.js` → GitHub)·기능의 화면과 테마 따라가기), scenarios(아카커맨드 없음: 두 스크립트가 안내 배너 하나를 함께 씀, 아카커맨드가 답했는데 이어지지 못함: [다시 연결], 프로토콜 버전이 다른 스크립트: `host.js`의 알림), library(끄면 안내 배너, 실제 HMR 재등록(테스트 중에 소스 파일 끝에 빈 줄을 더했다 되돌린다), 제공 쪽 없음·늦게·버전 불일치·옛 아카커맨드의 라이브러리 안내 배너), harness(넷 다). **아카라이브**: smoke(인자가 없을 때, 몇 초): 세 스크립트 주입·연결, 기능의 화면이 사이트 테마로 열림, 글쓰기 본문의 목록·후보 이미지·remove·target·insertHtml·입력 변환(`/tmd`: 굵게·제목 줄·접기·코드 블록 나가기·Backspace로 서식 풀기)·에디터로 넣은 HTML(이어 친 글자 위치·인라인 스타일 없음·실행 취소: 명령어는 한 번에 치기 전으로, 입력 변환은 바꾸기 전 글자로)·업로드. all: harness + smoke |
| `pnpm browser:check [--firefox] [url] [초]` | 페이지를 열어 스크립트의 로그(`tools/scripts.mjs`에 적은 로그 접두어별로, 스크립트마다 몇 줄인지도)와 스크립트 오류를 출력 (`--keep`, `--all-errors`). 같은 주소의 탭이 열려 있으면 새 탭 대신 그 탭을 새로 고친다. 브라우저가 꺼져 있으면 띄운다(닫지 않는다). `--keep`이면 연 탭도 닫지 않는다 |
| `pnpm browser:stop [--chrome \| --firefox] [--force]` | 테스트 브라우저 닫기 (기본은 둘 다, 꺼져 있으면 건너뜀, 다른 작업 폴더가 락을 잡았으면 `--force` 없이는 건너뜀) |

## 여러 세션이 동시에 작업할 때

- **세션마다 git 워크트리 하나·기능 브랜치 하나**를 쓴다. 한 작업 폴더에서 두 세션이 브랜치를 바꾸거나 같은 파일을 고치지 않는다. 메인 작업 폴더는 `main`에 두고 브랜치를 바꾸지 않는다.
  - 새 워크트리에는 `node_modules`가 없으므로 먼저 `pnpm install`을 한다. 테스트용 개발 서버(`dev:test`)의 포트·상태 파일은 작업 폴더마다 따로라 서로 섞이지 않는다.

### 사용자가 다른 워크트리의 브랜치를 볼 때

메인 작업 폴더를 detached HEAD로 바꾼다.

```bash
git worktree list                 # 브랜치와 워크트리 폴더 확인
git switch --detach <브랜치>      # 그 브랜치의 마지막 커밋을 본다 (HMR로 바로 반영)
git switch main                   # 다 봤으면 main으로 돌아온다
```

- detached HEAD에는 **커밋된 내용만** 보인다. 에이전트는 사용자에게 확인을 부탁하기 전에 작업을 커밋하고, 브랜치 이름과 위 명령을 함께 알린다. 그 뒤 고친 것도 다시 커밋해야 사용자가 `git switch --detach <브랜치>`로 다시 받을 수 있다.
- 이것은 사용자가 보기 위한 예외다. 에이전트는 detached 상태에서 고치거나 커밋하지 않는다(고칠 것은 그 브랜치의 워크트리에서). 메인 작업 폴더가 detached HEAD이면 사용자가 검토 중인 것이니 그대로 둔다.
- 브랜치에서 `package.json` 의존성이 바뀌었으면 `pnpm install`, 헤더·버전이 바뀌었으면 Tampermonkey 스크립트를 다시 설치해야 한다. `main`으로 돌아온 뒤에도 마찬가지다.
- 코드만 훑어볼 때는 바꿀 필요 없이 `git diff main...<브랜치>`나 워크트리 폴더를 직접 연다.

### 테스트 브라우저 락

테스트 브라우저는 한 번에 한 작업 폴더만 쓴다. `tools/browser/lock.mjs`가 브라우저(Chrome·Firefox)마다 락을 둔다.

- `withBrowser`가 붙을 때 락을 잡는다. 다른 작업 폴더가 잡고 있으면 오류를 내고 멈춘다. 그때는 다른 브라우저(Chrome ↔ `--firefox`)를 쓰거나 그 세션이 끝나기를 기다린다. 끝난 것을 확인했을 때만 `ACC_LOCK_STEAL=1`로 가져온다.
- 잡은 작업 폴더의 테스트 서버가 떠 있거나 30분 안에 썼으면 살아 있는 락으로 본다. 둘 다 아니면 버려진 락으로 보고 가져간다.
- 락은 `pnpm dev:test:stop`(이 작업 폴더의 락 모두)이나 `pnpm browser:stop`(닫은 브라우저)으로 풀린다.
- 설치 기록은 스크립트마다 남는다(`browser:install`). 락을 잡았을 때 이 작업 폴더의 테스트 서버가 띄우는 스크립트 중 다른 작업 폴더(다른 저장소 포함)가 설치한 것이 있으면 알린다. 그러면 `browser:install`로 다시 설치한다.
- 테스트 프로필과 락은 아카커맨드를 쓰는 다른 저장소와 함께 쓴다(Tampermonkey 하나에 여러 스크립트).

### 머지 충돌 줄이기

- 스쿼시 머지 전에 `main`을 rebase해 충돌을 브랜치 쪽에서 푼다.
- 여러 세션이 함께 쓰는 코드(`command/index.js`·`arca-command-client` 등)를 바꿔야 하면 그 변경을 먼저 작은 브랜치로 `main`에 넣고, 다른 세션은 rebase해 받는다. 두 세션이 같은 공용 파일을 동시에 고치지 않는다.
