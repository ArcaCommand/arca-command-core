# AGENTS.md

이 저장소(`ArcaCommand/arca-command-core`)는 아카라이브(`https://arca.live/b/*`)의 명령어 엔진 유저스크립트 **아카커맨드**와 클라이언트 패키지 **`arca-command-client`**를 관리한다. 다른 저장소의 스크립트와는 `arca-command-client`의 메시지로만 연결된다.

## 문서 구성

| 파일 | 역할 |
| --- | --- |
| `AGENTS.md` | 상시 적용되는 핵심 규칙 **원본** |
| `CLAUDE.md` | `AGENTS.md`를 가리키는 **심볼릭 링크** (직접 편집 금지) |
| [README.md](README.md) | 프로젝트 소개·빌드·배포·테스트 명령 요약 |
| [docs/protocol-and-settings.md](docs/protocol-and-settings.md) | 모듈 트리, 프로토콜·라이브러리(`provide`/`use`), 설정 화면 상세 |
| [docs/command-spec.md](docs/command-spec.md) | 명령어 동작 방식, `CommandDef` 등록 스펙, 플래그·인자 규칙 |
| [docs/ui-rules.md](docs/ui-rules.md) | Shadow DOM/`stopKeyLeaks`, `--acc-*` 테마, 포커스·키보드·피커 UI 규칙 |
| [docs/testing-and-release.md](docs/testing-and-release.md) | 빌드/배포 상세, `test-client`, 유닛/브라우저 테스트, 워크트리·브라우저 락 상세 |

- **해당 영역을 수정하기 전에 위 `docs/` 문서를 먼저 읽는다.**
- `CLAUDE.md` 심볼릭 링크가 깨졌다면 Git Bash에서 `rm -f CLAUDE.md && MSYS=winsymlinks:nativestrict ln -s AGENTS.md CLAUDE.md`로 복구한다(`core.symlinks true`, `core.longpaths true` 유지).

## 작업 방식 · 마무리

- **기능 단위 브랜치**: `main`에서 바로 작업하지 않고 기능 하나마다 `main`에서 새 브랜치를 만든다(동시 작업 시 아래 다중 세션 규칙). 작업 완료 후 스쿼시 머지하고 브랜치를 삭제한다.
- **규칙 변경 분리**: `AGENTS.md`·`docs/` 규칙 변경은 기능 작업과 섞지 않고 따로 커밋한다. 이유는 이행에 필요할 때만 적는다.
- **버전·배포 금지**: `package.json` 버전은 기능 브랜치에서 올리지 않고 `main` 머지 후 `main`에서 올린다. 사용자가 먼저 말하기 전까지 버전 업을 권하거나 묻지 않는다. `arca-command-client` 버전을 올릴 때는 `packages/create-arca-command/src/generate.js`의 `VERSIONS['arca-command-client']`도 같은 커밋에서 같은 버전으로 올린다(빠뜨리면 `pnpm test`가 실패한다).
- **`git push` 금지**: 사용자가 하라고 할 때만 한다(`main` 푸시 시 자동 배포될 수 있음).
- **사용자 포트 보호**: 사용자가 띄운 `pnpm dev` 포트(`tools/scripts.mjs`의 `USER_PORTS`: `3200`, `3230`, `3231`, `3210`, `3220`)는 끄거나 테스트에 쓰지 않는다.
- **작업 마무리 3단계**:
  1. `pnpm test` 통과 확인 후 커밋 (`AGENTS.md`·`docs/`만 고쳤으면 테스트 없이 커밋)
  2. 에이전트가 띄운 테스트 서버 종료 (`pnpm dev:test:stop`)
  3. 사용자가 거들어야 하는 경우가 아니면 테스트 브라우저 종료 (`pnpm browser:stop`)

## 프로젝트 구조 · 아키텍처 경계

| 패키지 | 산출물 | 역할 |
| --- | --- | --- |
| `packages/arca-command-client` | `arca-command-client` (npm) | 명령어·설정·라이브러리 클라이언트, 프로토콜, `THEME_CSS` |
| `packages/arca-command-core` | `ArcaCommand.user.js` | 명령어 엔진(`command/`), 아카라이브 지식(`site/`), 토스트(`ui/`), 호스트(`host.js`) |
| `packages/test-client` | 테스트 스크립트 A·B (미배포) | 프로토콜/UI 검증용 클라이언트 |
| `packages/create-arca-command` | `create-arca-command` (npm) | 클라이언트를 쓰는 새 스크립트 프로젝트 만들기(`templates/`) |

```
아카커맨드:  platform · arca-command-client/protocol · theme  ←  command
            platform  ←  site  ←  ui  ←  host  ←  main   (host는 command도 import)
```

- **오른쪽은 왼쪽만 import**하고 역방향은 금지한다.
- **스크립트 간 격리**: 다른 스크립트는 아카커맨드를 import하지 않고 `arca-command-client` 메시지로만 통신한다. 아카커맨드의 bare import는 `$`(GM API), `arca-command-client/protocol`, `arca-command-client/theme`뿐이다.
- **공용 패키지(`shared`) 금지**: `platform/`은 각 저장소에 복사 관리한다.
- **`arca-command-client` 독립성**: 자기 패키지 밖(`platform/` 포함)을 import하지 않는다.
- **`create-arca-command`**: 의존성 없는 Node 스크립트로 두고 자기 패키지 밖을 import하지 않는다. 템플릿(`templates/`)은 이 문서와 [docs/ui-rules.md](docs/ui-rules.md)의 기능 쪽 규칙을 따르고, 패키지 매니저는 만드는 사람이 고르므로 pnpm 전용 문법을 쓰지 않는다. 템플릿이 받는 클라이언트 버전(`src/generate.js`의 `VERSIONS`)은 클라이언트 버전과 함께 올린다(`pnpm test`가 확인).
- **엔진(`command/`) 격리**: `platform/`과 `arca-command-client/protocol`·`theme`만 import한다. 사이트가 바뀌면 깨지는 코드(선택자·DOM 구조·주소 판별·에디터·업로드)와 멤버 지식은 엔진에 두지 않고, `host.js`가 `startCommands`나 콜백(`picture` 등)으로 넘긴다.
- **단일 진입점**: `command/` 밖에서는 `command/index.js`만 import한다.
- **공용 코드·빈 파일**: 빈 파일을 미리 만들지 않는다. 공용 코드는 필요 시 `command/`(또는 프로토콜)로 올린다.
- **페이지 종류(`PAGE`)**: `list`, `article`, `write`, `edit`, `other` (주소 형태로만 판별, `site/page.js`).
- **하위 호환·사칭 방어**: 프로토콜 비호환 변경 시에만 `PROTOCOL`을 올린다. 페이지 스크립트도 같은 CustomEvent(`detail`은 JSON 문자열만)를 보낼 수 있으므로 수신 값·`from`·인자를 신뢰하지 않고 모양을 검증한다.

## 명령어 · UI · 코드 핵심 규칙

- **명령어**: 기능은 입력 필드 키를 직접 받지 않고 `CommandDef` 콜백·JSON 직렬화 값만 주고받는다. 친 글자를 그 자리에서 바꾸는 기능(마크다운 입력 모드 등)은 `registerTransform`으로 등록한다. 플래그 파싱은 `command/command-line.js` 한 곳에서만 처리한다. (상세: [docs/command-spec.md](docs/command-spec.md))
- **UI**: 모든 팝업·화면은 Shadow DOM 안에 만들고 `THEME_CSS`(`--acc-*` 변수)를 붙인다. 호스트에는 `data-arca-command` 속성(`client.hostAttribute`)과 `stopKeyLeaks(host, onKeyDown)`(`arca-command-client`의 것)를 반드시 걸고, 안쪽 요소에 `keydown` 핸들러를 직접 달지 않는다. (상세: [docs/ui-rules.md](docs/ui-rules.md))
- **패키지 매니저**: **pnpm만 사용**한다(`npm install`·`npx` 대신 `pnpm`·`pnpm exec`).
- **GM API·빌드**: `GM_*`는 전역이 아니라 `import { ... } from '$'`로 가져오고, `@grant`는 `autoGrant`에 맡긴다. 메타데이터 수정은 `userscript.meta.js`만 고친다. 빌드 타겟은 `chrome117`·`firefox130`.
- **로그·디버그·언어**: `console.*` 대신 `platform/log.js`(`log`·`error`)를 쓰고, 디버그 전용 코드는 `if (__DEBUG_BUILD__)`로 감싼다. 주석과 사용자에게 보이는 문구는 한국어로 쓴다.

## 테스트 기준 · 사이트 보호

상세 하네스, 테스트 클라이언트, 디버그 게이트, 배포 절차는 [docs/testing-and-release.md](docs/testing-and-release.md)를 본다.

- **기본 검증**: 수정마다 먼저 `pnpm test`(Vitest)를 돌린다. `AGENTS.md`·`docs/`만 고쳤으면 테스트(유닛·브라우저)를 돌리지 않는다.
- **언제 브라우저 테스트까지 돌리나**:
  - `command/` 판단·프로토콜·브리지·설정 흐름만 고쳤다면 `pnpm test` + `pnpm build`까지.
  - UI 레이아웃·CSS·Shadow DOM·`stopKeyLeaks`만 고쳤다면 `pnpm browser:ui`(하네스 페이지, 몇 초). 사이트에서만 생기는 모양이 걱정되면 smoke도.
  - 브라우저 테스트는 하네스(로컬 빈 페이지에 Tampermonkey가 디버그 빌드를 실제로 주입, `ui`·`basic`·`scenarios`·`library`)와 실제 아카라이브(`smoke`)로 나뉜다. 아래에 닿으면 `pnpm browser:test`(smoke)를 돌린다:
    1. `site/`·`host.js` (아카라이브 페이지·에디터·업로드·테마)
    2. 입력 필드 커서·텍스트 교체(`text-field.js`·`typed-slash.js`)·한글 조합(`ime-keys.js`)
    3. 유저스크립트 헤더·빌드 설정·Tampermonkey(GM API·Firefox 샌드박스) — 하네스 묶음(`pnpm browser:test harness`)도
  - 고친 곳이 하네스 묶음에만 있는 검사(연결·라이브러리·안내 배너·HMR)에 닿으면 그 묶음을 돌린다.
  - 배포용 버전 업 전에는 두 브라우저(Chrome·Firefox)로 `pnpm browser:test all`(하네스 전부 + smoke)을 돌린다.
- **새 기능 테스트**: 스펙·서비스 추가 시 유닛 테스트를 먼저 더하고, 사이트·입력 필드·UI에 닿으면 `test-client`와 `tools/browser/command-check.mjs`에도 추가한다.
- **브라우저 연결·닫기**: 테스트 스크립트는 반드시 `withBrowser`로 연결한다(`connect()` 직접 호출 금지). 테스트 스크립트 안에서 브라우저를 닫지 않고, 턴 종료 시 `.claude/settings.json` Stop 훅 확인과 함께 에이전트가 `pnpm browser:stop` 여부를 결정한다.
- **사이트 보호**: 아카라이브에 글·댓글·추천 등 남는 동작을 절대 하지 않는다(`guardSiteWrites`가 비-GET 요청을 차단). 글보기는 공지 글을 제외하고(`articleLinkSelector`), 채널은 `findTestChannel(page)`로 고른다.

## 여러 세션 동시 작업

- **워크트리 분리**: 세션마다 **git 워크트리 하나·기능 브랜치 하나**를 사용한다. 메인 작업 폴더는 `main`에 두고 직접 브랜치를 바꾸거나 고치지 않는다(새 워크트리에서는 먼저 `pnpm install`).
- **사용자 확인용 `detached HEAD`**: 사용자가 다른 브랜치를 확인할 때만 메인 폴더를 `git switch --detach <브랜치>`로 쓴다. 에이전트는 확인 요청 전 반드시 커밋하고, `detached HEAD` 상태에서 수정·커밋하지 않는다.
- **테스트 브라우저 락**: 한 번에 한 작업 폴더만 브라우저(Chrome·Firefox)를 쓴다. 다른 작업 폴더의 락이 살아 있으면 건드리지 않고, 종료를 확인한 경우에만 `ACC_LOCK_STEAL=1`로 회수한다.
- **충돌 최소화**: 스쿼시 머지 전 `main`을 rebase하고, 공용 파일(`command/index.js`, `arca-command-client`) 변경은 먼저 작은 브랜치로 머지한 뒤 rebase한다.
