# AGENT.md

이 저장소(`ArcaCommand/arca-command-core`)에는 아카라이브(`https://arca.live/b/*`)의 명령어 엔진 유저스크립트 **아카커맨드**와, 다른 스크립트가 아카커맨드에 명령어를 등록하는 패키지 **`arca-command-client`**가 있다.
아카커맨드를 쓰는 스크립트 **홀로어시스트**(홀로라이브 명령어)·**아카에센셜**(편의 명령어)은 다른 저장소에 있고, 이 저장소와는 `arca-command-client`의 메시지로만 연결된다.
이 파일은 이 프로젝트에서 작업하는 에이전트(Claude 등)와 사람이 따라야 할 **구현 규칙**을 모은다.

## 문서 구성과 관계

| 파일 | 역할 |
| --- | --- |
| `AGENT.md` | 구현 규칙·작업 방식의 **원본**. 규칙을 고칠 때는 항상 이 파일을 수정한다. |
| `CLAUDE.md` | `AGENT.md`를 가리키는 **심볼릭 링크**. Claude Code가 프로젝트 지침으로 자동으로 읽는 파일 이름이라 링크로만 둔다. 내용을 직접 쓰지 않는다. |
| `README.md` | 프로젝트 소개·구성·빌드 방법 등 기능이 아닌 설명. |

- 링크가 깨졌거나 일반 파일로 바뀌었다면 지우고 Git Bash에서 다시 만든다. `MSYS=winsymlinks:nativestrict`가 없으면 Git Bash의 `ln -s`는 링크 대신 복사본을 만들므로 반드시 붙인다 (PowerShell의 `New-Item -ItemType SymbolicLink`는 관리자 권한이 필요하다):

  ```bash
  rm -f CLAUDE.md && MSYS=winsymlinks:nativestrict ln -s AGENT.md CLAUDE.md
  ```

- 이 저장소는 Windows에서 링크가 유지되도록 `git config core.symlinks true`를 켜 두었다.
- `git config core.longpaths true`도 켜 두었다(없으면 `git worktree remove`가 "Filename too long"으로 실패). 새로 clone할 때는 `git clone -c core.symlinks=true -c core.longpaths=true`로 받는다.

## 작업 방식

- **기능 단위로 브랜치를 나눠 작업한다.** `main`에서 바로 작업하지 않고, 기능 하나(추가·변경·수정)마다 `main`에서 새 브랜치를 만든다. 여러 세션이 함께 작업할 때는 맨 아래 "여러 세션이 동시에 작업할 때"를 따른다.
- 작업이 끝난 브랜치는 **스쿼시 머지**(`git merge --squash`, PR이면 Squash and merge)로 `main`에 합친다. 머지한 브랜치는 지운다.
- 새로운 구현 규칙이 생기면(반복해서 지켜야 할 결정) 이 파일에 추가한다. `AGENT.md` 규칙 변경은 기능 작업과 섞지 않고 따로 커밋한다.
  - 규칙에 이유는 이행에 필요할 때만 쓴다(빼면 같은 실수를 되풀이하거나 새 경우를 판단할 수 없을 때). 규칙만으로 할 일이 분명하면 "~하기 위해서다"·"~때문이다"를 덧붙이지 않는다.
- **버전**(`packages/arca-command-core/package.json`, `packages/arca-command-client/package.json`)은 기능 브랜치에서 올리지 않는다. `main`에 스쿼시 머지한 뒤 `main`에서 따로 올린다. 버전이 올라간 채로 `main`이 올라가면 바로 배포된다("배포").
  - 에이전트는 사용자가 먼저 말하기 전까지 버전을 올리자고 권하거나 묻지 않는다(머지 뒤 마무리 질문에도 넣지 않는다). 배포 시점은 사용자가 정한다.
  - 버전을 올리기 전에 두 브라우저로 `pnpm browser:test all`을 돌린다("언제 브라우저 테스트까지 돌리나").
- 사용자가 띄우는 `pnpm dev` 서버의 포트(`tools/scripts.mjs`의 `USER_PORTS`: 이 저장소의 아카커맨드 3200·테스트 클라이언트 3230·3231, 아카커맨드를 쓰는 다른 저장소의 3210·3220)는 끄거나 테스트에 쓰지 않는다.
- `git push`는 사용자가 하라고 할 때만 한다. `main`에 올리면 배포될 수 있다.

### 작업 마무리

작업 하나를 마칠 때 아래를 빠뜨리지 않는다.

1. `pnpm test`가 통과하는지 보고 커밋한다.
2. 에이전트가 띄운 테스트용 개발 서버를 `pnpm dev:test:stop`으로 내린다.
3. 테스트 브라우저는 사용자가 거들어야 하는 경우가 아니면 `pnpm browser:stop`으로 닫는다("브라우저 테스트"의 브라우저 닫기 규칙).

## 프로젝트 구조

pnpm workspace 하나에 배포하는 유저스크립트 하나, 클라이언트 패키지 하나, 테스트용 클라이언트 스크립트 하나가 있다.

| 패키지 | 결과 | 맡는 것 |
| --- | --- | --- |
| `packages/arca-command-client` (`arca-command-client`) | 패키지 | 아카커맨드에 명령어·설정 탭을 등록하는 클라이언트와 메시지 프로토콜, 공용 화면 색(`THEME_CSS`). 다른 저장소의 스크립트와 서드파티가 받아 쓴다 |
| `packages/arca-command-core` | 아카커맨드 `ArcaCommand.user.js` | 명령어 엔진·설정 화면·아카라이브 지식·토스트 |
| `packages/test-client` (`arca-command-test`) | 테스트 스크립트 둘 (배포하지 않음) | `arca-command-client`의 기능을 모두 쓰는 테스트 클라이언트. 같은 코드로 A(`아카커맨드 테스트`, 모든 기능)와 B(`아카커맨드 테스트 B`, 여러 스크립트 테스트)를 띄운다("테스트 클라이언트") |

- 다른 스크립트와는 **`arca-command-client`의 메시지로만** 이야기한다. 아카커맨드는 다른 스크립트를 알지 못하고, 다른 스크립트도 아카커맨드를 import하지 않는다. 아카커맨드가 쓸 수 있는 bare import는 `$`(GM API)와 `arca-command-client/protocol`·`arca-command-client/theme`뿐이다.
- 공용 패키지(`shared`)는 두지 않는다. `platform/`은 스크립트(저장소)마다 쓰는 파일만 복사해 둔다. 다른 저장소에 같은 파일의 복사본이 있다(홀로어시스트의 `ui/picker/`·`ui/twemoji.js`는 엔진 `command/ui/`의 복사본). 고친 것이 그쪽에도 필요하면 그 저장소에서 따로 고친다.
- `arca-command-client`를 바꾸면 그것을 쓰는 다른 저장소가 새 버전을 받아야 반영된다. 하위 호환 규칙은 "스크립트 사이 프로토콜"을 따른다. npm으로 배포하고("배포"), 다른 저장소는 npm의 버전을 받는다.
- 명령어를 받는 체계는 사이트·멤버를 모르는 **명령어 엔진**(`command/`)으로 두고, 아카라이브 지식은 `site/`, 유저스크립트·브라우저 기반은 `platform/`에 둔다.

```
packages/
├─ arca-command-client/src/ # arca-command-client. 이 패키지 밖은 import하지 않는다 (platform/도 쓰지 않는다)
│  ├─ index.js          # createClient(info, { gate }) → { ready, status·onStatus·mismatch, supports, page, isDark, hostAttribute, registerCommand, registerSettings, openSettings, toast, upload, insertHtml, saveUndo, provide, use }, 스펙 타입
│  ├─ menu.js           # setupClientMenu: Tampermonkey 메뉴를 연결 상태에 따라 `설정`·`⚠ 아카커맨드 필요`·`⚠ 아카커맨드 버전이 맞지 않음`으로
│  ├─ notice.js         # setupClientNotice: 아카커맨드가 없거나 버전이 맞지 않을 때 화면 아래 안내 배너 (스크립트가 여럿이어도 하나)
│  ├─ theme.js          # THEME_CSS (arca-command-client/theme): 모든 화면이 함께 쓰는 색 변수와 all: initial·color-scheme
│  └─ protocol.js       # 메시지 프로토콜 (arca-command-client/protocol): 이벤트 이름·메시지 종류·프로토콜 버전, 파일 싣기(toWire·fromWire), PAGE, 라이브러리 이름·버전 비교(serviceScript·satisfies)
├─ arca-command-core/src/ # 아카커맨드
│  ├─ main.js           # 진입점: startHost, HMR
│  ├─ host.js           # 페이지 판별, startCommands(아카라이브 입력 필드·테마·호스트 속성, 다른 스크립트에 줄 info·services), 테마 감시, Tampermonkey 메뉴 `설정`
│  ├─ command/          # 명령어 엔진. 사이트·홀로라이브·멤버를 모르고 platform/과 arca-command-client/protocol만 import한다. 밖(host.js)에서는 index.js만 쓴다
│  │  ├─ index.js       # 입구: startCommands(→ themeChanged), registerCommand·registerSettings·openSettings(엔진 안 `/settings`·메뉴용), fromWire, 스펙 타입
│  │  ├─ bridge.js      # 다른 스크립트와 연결하는 브리지: 받은 명령어·설정 탭을 프록시 정의로 등록하고 콜백은 메시지로 호출한다. 클라이언트가 호출하는 기능은 services로.
│  │  │                 #   라이브러리(provide·use) 중개: 이름 주인·상태·버전·호출을 넘기고 돌려준다
│  │  ├─ library-notice.js # 필요한 라이브러리가 없거나 버전이 맞지 않을 때의 안내 배너 (아카커맨드가 그린다)
│  │  ├─ config.js      # startCommands로 받은 설정 (richFields·plainFields·isDark·hostAttribute), 섀도 호스트 만들기(createHost·applyHostTheme)
│  │  ├─ registry.js    # 명령어 레지스트리 (registerCommand → { refresh }), 명령어 스펙(CommandDef: places·suggest·enter·pick·run)
│  │  ├─ command-line.js # 명령어 줄 읽기: 플래그·인자 파서 (parseArgs), 입력 필드의 `/이름 [플래그] 인자` 읽기 (readFieldCommand), 옵션 바 내용 (flagLine)
│  │  ├─ field/
│  │  │  ├─ index.js    # 입력 필드 명령어 핸들러: 키·한글 조합·명령어 목록·후보·그리드·두 번째 단계를 한 피커로 (startCommands의 fields가 참일 때)
│  │  │  ├─ text-field.js # 명령어를 바로 실행하는 입력 필드: 커서 앞 텍스트 읽기·바꾸기·위치 (readCaret → Spot). 필드의 선택자는 config에서 받는다
│  │  │  └─ typed-slash.js # 입력 필드에서 사용자가 직접 친 `/` 기억하기 (isTypedSlash·keepTypedSlash·forgetTypedSlash)
│  │  ├─ palette/       # 명령어 팔레트 (startCommands가 시작)
│  │  ├─ settings/      # 설정 화면 (startCommands가 시작, `/settings` 명령어도). 스크립트마다 설정 하나를 등록한다(bridge가 받은 registerSettings).
│  │  │                 #   명령어 뷰(스크립트 드롭다운 › 공통 설정·명령어)·라이브러리 뷰·정보 뷰(엔진과 이어진 스크립트의 버전)로 나뉜다
│  │  │                 #   화면은 그리기만 하고 값 읽기·바꾸기·동작은 스크립트의 함수(read·setEnabled·setOption·reset·runAction)를 호출한다
│  │  └─ ui/
│  │     ├─ picker/     # 후보 피커: 커서 아래 목록(inline)·검색창과 그리드(full). 후보는 { item, name, label, chip, hit }, 이미지는 glyph(이모지)·picture(그 밖의 이미지) 콜백으로 받는다
│  │     ├─ flag-line.js # 옵션 바: 목록과 상태 표시줄 사이에 명령어 옵션(플래그)을 칩으로 (내용은 command-line.js의 flagLine)
│  │     ├─ picture.js  # 후보 이미지: 후보의 picture 키로 명령어의 picture(key)에서 이미지(Blob)를 받아 동그란 canvas로 (받기 전에는 twemoji)
│  │     └─ twemoji.js  # 이모지 → 인라인 SVG (twemoji). CSP 때문에 <img>를 쓰지 않는다
│  ├─ platform/         # log·dom·ime-keys·http·local-cache·debug-gate·storage
│  ├─ site/             # 아카라이브에 대한 지식. 사이트가 바뀌면 여기를 고친다
│  │  ├─ page.js        # 페이지 종류 판별
│  │  ├─ theme.js       # 사이트 어두운 테마 판별 (isDarkPage), 섀도 호스트 속성(HOST_ATTRIBUTE = 공개 프로토콜 data-arca-command), 열린 화면 테마 따라가기 (followSiteTheme)
│  │  ├─ fields.js      # 명령어를 바로 실행하는 입력 필드의 선택자 (본문 RICH_EDITOR, 댓글창 COMMENT_BOX)
│  │  ├─ editor.js      # 글쓰기 에디터(Froala): getEditor, 커서 위치에 HTML 넣기(insertHtml), 실행 취소 단계(saveUndo)
│  │  └─ upload.js      # 글쓰기 에디터 설정대로 이미지 업로드 (uploadAll → 장마다 { link }). 올린 주소는 조회 키가 30분쯤 뒤 만료되므로 글 밖에 저장하지 않는다
│  └─ ui/toast.js       # 화면 아래 잠깐 뜨는 토스트 (showToast(문자열, 시간), 시간 0이면 진행 상황처럼 계속 둔다). 다른 스크립트는 client.toast로 호출한다
packages/test-client/   # 테스트 클라이언트 ("테스트 클라이언트"). 기능 쪽 스크립트와 같은 구조(main·client·settings·features)
packages/*/test/        # 유닛 테스트 ("유닛 테스트"). src/와 같은 폴더 구조
tools/                  # 테스트 도구 ("브라우저 테스트"). scripts.mjs: 테스트하는 스크립트 목록, test/gm.js: 유닛 테스트의 가짜 GM API
.github/workflows/      # 배포 ("배포"). release.yml: 아카커맨드 Release, publish-client.yml: arca-command-client npm
```

### 폴더 사이 import 방향

```
아카커맨드:      platform·arca-command-client/protocol·theme ← command
                platform ← site ← ui ← host ← main          (host는 command도 쓴다)
```

- 오른쪽은 왼쪽을 가져다 쓸 수 있고, 반대로는 쓰지 않는다.
- **다른 스크립트(기능 쪽)는 아카커맨드를 import하지 않는다**(다른 저장소다). 명령어·설정 탭 등록, 페이지 종류(`client.page`, `PAGE`)·테마(`client.isDark()`)·섀도 호스트 속성(`client.hostAttribute`)·토스트(`client.toast`)·이미지 업로드(`client.upload`)·본문 넣기(`client.insertHtml`)·실행 취소 단계(`client.saveUndo`)·설정 화면 열기(`client.openSettings`)는 모두 `client.js`의 `client`로 쓴다.
- 기능에 아카라이브 지식(선택자·에디터 등)이 새로 필요하면 기능에 넣지 말고 아카커맨드의 `site/`에 두고 `host.js`의 `services`와 `arca-command-client`에 기능을 더한다(프로토콜을 넓힐 때는 아래 "스크립트 사이 프로토콜"을 따른다).
- `arca-command-client`는 자기 패키지 밖을 import하지 않는다(`platform/`도 쓰지 않는다). 서드파티가 이것만 받아 쓸 수 있어야 한다.
- `command/`는 `platform/`과 `arca-command-client/protocol`·`arca-command-client/theme` 말고는 import하지 않는다. 사이트에 맞출 것(입력 필드 선택자·테마·호스트 속성)과 다른 스크립트에 줄 것(info·services)은 `host.js`가 `startCommands`로 넘긴다. 엔진에 사이트·멤버 지식이 필요해지면 엔진에 넣지 말고 설정이나 콜백(예: 명령어의 `picture`)으로 받게 한다.
- `command/` 밖에서는 `command/index.js`만 import한다(엔진 안쪽 파일을 직접 쓰지 않는다). 필요한 것이 없으면 `index.js`에서 내보낸다.
- 새 파일은 **그 파일이 가져다 쓰는 것 중 가장 오른쪽 폴더와 같거나 더 오른쪽**에 둔다. 예: 아카라이브 선택자를 알면 `platform`이 아니라 `site`.
- 같은 파일 안에 왼쪽 폴더에 둘 부분과 오른쪽 폴더에 둘 부분이 섞이면 나눈다(예: 엔진의 `ui/twemoji.js`는 사이트를 모르는 그리기만 맡는다).

### 설정 화면과 기능 쪽 스크립트

기능 쪽 스크립트의 기능 스펙(`id`·`pages`·`options`·`actions`·`run(ctx)` 등)은 그 저장소의 AGENT.md에 있다. 아카커맨드가 알아야 하는 것은 아래뿐이다.

- 설정 화면(`command/settings/`)은 스크립트가 `client.registerSettings`로 넘긴 기능 목록(`SettingsItem`)과 `options` 스펙만 보고 그린다. 새 종류의 입력(숫자 등)이 필요하면 `command/settings/index.js`의 `SettingOption`, `command/settings/panel.js`의 `renderOption`을 고치고, 기능 쪽 스크립트의 값 검사(`settings/store.js`의 `isValid`)도 그 저장소에서 맞춘다.
- 설정 화면은 값을 직접 저장하지 않는다. GM 저장소가 스크립트마다 따로라서, 화면은 스크립트가 등록한 함수(`read`·`setEnabled`·`setOption`·`reset`·`runAction`)를 메시지로 호출해 값을 읽고 바꾼다. 그래서 `SettingsItem`에는 함수를 넣지 않는다. 값이 화면 밖(다른 탭)에서 바뀌면 스크립트가 `registerSettings`가 돌려준 `changed()`를 호출한다.
- 설정 화면은 헤더의 `명령어 | 라이브러리 | 정보`로 뷰를 나눈다(라이브러리를 주고받는 스크립트가 없으면 라이브러리를, 명령어 스크립트가 없으면 명령어를 뺀다. 정보는 늘 있어 등록한 스크립트가 없어도 열린다).
  - 명령어 뷰: 위에 스크립트 선택 줄(`스크립트 [드롭다운]  명령어 n개`), 왼쪽 목록 맨 위에 `공통 설정` 하나, 그 아래 제목 없이 구분선으로 나눠 명령어·기능(`items`).
  - 라이브러리 뷰: `없는 라이브러리`, 라이브러리 스크립트, 라이브러리를 주고받는 명령어 스크립트. 라이브러리 스크립트(`items` 없이 라이브러리만 주고받는 스크립트)는 명령어 뷰의 드롭다운에 두지 않는다. 라이브러리 스크립트의 공통 설정은 라이브러리 뷰의 상세에 `설정`으로 보인다.
  - 정보 뷰: 왼쪽 목록 맨 위에 엔진 자신(`startCommands`의 `about`: 이름·버전·빌드·링크·새 버전 확인), 구분선 아래 `이어진 스크립트`(bridge가 `setConnections`로 알린다). 메시지 프로토콜 버전이 달라 연결하지 않은 스크립트도 여기에만 보인다. 화면에는 `⚠ 호환성`으로 안내하고 상세에는 `메시지 프로토콜 버전`이라고 쓴다('규약'이라는 말을 화면에 쓰지 않는다).
- 공통 설정(예전의 의존 모듈)은 `registerSettings`의 `common`으로 명령어(`items`)와 **따로** 받는다. 섹션(`CommonSection`: `id`·`title`·`description`·`options`·`actions`)을 스크립트마다 `공통 설정` 하나에 모아 보이고, `사용` 스위치는 없다. 섹션 `id`는 `items`의 id와 겹치지 않게 하고, 값은 `read`·`setOption`·`reset`·`runAction`에서 기능 id로 주고받는다. 명령어가 어느 섹션을 쓰는지는 설정 화면에 보이지 않는다(`SettingsItem`에 `library`·`requires`가 없다).
- 페이지 종류(`PAGE`, 판별은 `site/page.js`): `list`(글 목록), `article`(글 보기), `write`(글쓰기), `edit`(글 수정), `other`(그 밖). 주소 형태로만 판별한다.

### 공용 코드는 필요할 때 만든다

빈 파일을 미리 만들어 두지 않는다. 여러 화면·명령어가 같은 명령어 체계 코드를 쓰게 되면 `command/`에 두고, 다른 스크립트에 필요하면 프로토콜(`arca-command-client`)으로 내준다.

### 스크립트 사이 프로토콜 (`arca-command-client/protocol`)

- window의 CustomEvent(`arca-command:host`·`arca-command:client`)로 주고받고, `detail`에는 **JSON 문자열만** 싣는다(Firefox는 다른 샌드박스가 만든 객체를 읽지 못한다). 파일은 base64(`toWire`·`fromWire`)로 싣는다.
- 핸드셰이크: 아카커맨드는 뜰 때 `ready`를 모두에게, 클라이언트는 뜰 때 `hello`를 보낸다. 어느 쪽이 먼저 떠도 맞물리고, 클라이언트는 새 호스트(`h`가 바뀜, HMR 포함)를 만나면 살아 있는 등록을 모두 다시 보낸다. `ready`에는 프로토콜 버전(`p`)과 `info`(page·dark·hostAttribute·services)가 실린다.
- 메시지 모양을 하위 호환되지 않게 바꾸면 `PROTOCOL`을 올린다. 메시지 종류·필드를 더하는 것은 하위 호환으로 한다(모르는 메시지는 무시된다).
  - `PROTOCOL`이 다르면 연결하지 않고 양쪽이 안내한다: 아카커맨드는 `onMismatch`(토스트), 클라이언트는 `status: 'mismatch'`(`setupClientMenu`의 메뉴). 클라이언트는 다른 버전의 `ready`를 받으면 `hello`로 자기 버전을 알린다.
  - 하위 호환으로 더한 호스트 서비스는 `ready`의 `services`(이름 목록)에 넣어 지원 여부를 알린다. 클라이언트는 목록에 없는 서비스를 보내지 않고(`call`은 거절하고 처음 한 번 알림, `fire`는 버림), 서비스는 `client.supports(이름)`로 미리 볼 수 있다. `services`가 없는 옛 아카커맨드는 모두 있는 것으로 본다.
- 호스트 서비스를 더할 때는 아카커맨드 `host.js`의 `services`와 `packages/arca-command-client/src/index.js`의 클라이언트 메서드를 함께 더한다(이름이 같아야 `supports`가 맞는다). 응답이 필요 없는 단방향 메시지는 아카커맨드가 없을 때 버린다(`fire`).
- 클라이언트 스크립트는 Tampermonkey 메뉴를 직접 달지 않고 `setupClientMenu(client, { register: GM_registerMenuCommand, unregister: GM_unregisterMenuCommand, signal })`를 쓴다.
- 아카커맨드가 없거나 프로토콜 버전이 맞지 않을 때의 화면 안내는 `setupClientNotice(client, { never, signal, installUrl? })`로 띄운다(`never`: 다시 보지 않기 값을 스크립트의 GM 저장소에). 배너는 페이지에 하나만 두고 스크립트끼리 배너의 `data-entries` 속성과 `arca-command:notice` 이벤트로 주고받는다. [설치하기]가 여는 주소(`installUrl`)는 기본이 `ARCA_COMMAND_INSTALL_URL`(최신 Release의 `ArcaCommand.user.js`)이다. `userscript.meta.js`의 `RELEASE`와 같은 주소이므로 바꾸면 함께 고친다.
- 페이지 스크립트도 같은 이벤트를 보낼 수 있다. 서드파티 등록을 받는 것이 목적이라 막지 않으므로, 메시지로 받는 값은 믿지 말고 모양을 확인해 쓴다.

#### 라이브러리 (스크립트끼리 주고받는 서비스)

- 클라이언트끼리 바로 이벤트를 주고받지 않는다. 제공(`provide`)·구독(`use`)·호출(`invoke`)은 늘 아카커맨드(`command/bridge.js`)를 거치고, 아카커맨드가 제공 쪽에 `call`(`m: 'provide'`)로 넘겨 응답(`reply`)을 돌려준다. 핸드셰이크·지연 로드·사라짐·HMR 재등록·버전·안내는 아카커맨드와 `arca-command-client`가 맡고 기능 쪽 스크립트는 신경 쓰지 않는다.
- 서비스 이름은 `<스크립트 id>/<서비스>`다. 아카커맨드는 앞부분이 그 클라이언트의 `hello`의 `info.id`와 같고, 그 이름을 먼저 등록한 클라이언트가 살아 있지 않을 때만 받는다(못 받으면 `unprovided`). 사칭은 이것으로 다 막을 수 없으므로 제공 쪽은 받은 인자·`from`을 믿지 않는다.
- 버전 비교는 `protocol.js`의 `satisfies`(caret 규칙) 한 곳에서 하고, 판정은 아카커맨드가 해서 `service` 메시지의 상태(`ready`·`missing`·`version`)로 알린다. 클라이언트는 `waiting`(연결 전)·`unsupported`(옛 아카커맨드)를 더한다.
- 라이브러리 기능은 `ready`의 `services`에 든 `'provide'`(`LIBRARY_SERVICE`)가 있는지로 지원 여부를 판단한다. 없으면 클라이언트는 라이브러리 메시지를 보내지 않고 `provide`는 처음 한 번 알리며, `use`는 `unsupported`가 된다.
- 꼭 필요한 라이브러리는 `createClient`의 `info.requires`(서비스 단위: `service`·`version`·`name`·`installUrl`)에 적는다. 없거나 버전이 맞지 않으면 **아카커맨드가** 안내 배너(`command/library-notice.js`)와 설정 화면(라이브러리 뷰의 `없는 라이브러리`, 스크립트 드롭다운·뷰 전환의 ⚠, 명령어 목록 아래 ⚠ 줄)에 알린다. `setupClientNotice`의 배너는 스크립트마다 패키지 버전이 달라 같은 배너를 다르게 그릴 수 있으므로 라이브러리 안내를 싣지 않는다(옛 아카커맨드라 라이브러리를 못 쓸 때의 `mismatch` 줄만).
- 설정을 등록하지 않은 스크립트도 라이브러리를 제공하거나 필요로 하면 아카커맨드가 그 스크립트를 라이브러리 뷰에 보인다(라이브러리 스크립트).

## 명령어 동작 방식

아카커맨드에 등록된 기능은 **`/`로 시작하는 명령어**로 실행한다. 어디서 `/`를 쳤느냐에 따라 두 가지로 동작한다.

| `/`를 친 곳 | 동작 |
| --- | --- |
| 글쓰기 본문(`.fr-element`)·댓글창(`textarea.reply-form-textarea`) | 팔레트 없이 **그 자리에서 바로** 동작한다. 예: `/e 키워드` → 커서 아래에 후보 |
| 입력 필드가 아닌 곳 (페이지 본문 등) | 화면 중앙에 **명령어 팔레트**(`command/palette/`)가 뜨고 거기에 명령어를 친다 |
| 그 밖의 입력 필드 (검색창·제목 등) | 아무것도 하지 않는다. `/`가 평소처럼 입력된다 |

- 바로 동작하는 입력 필드의 선택자는 아카커맨드의 `site/fields.js`에 두고 `host.js`가 `startCommands({ richFields, plainFields })`로 넘긴다. 바로 동작할 입력 필드를 늘릴 때는 `site/fields.js`와 `host.js`만 고친다.
- 입력 필드에서 명령어는 줄 처음이나 공백 뒤의 `/`, 그리고 **사용자가 직접 친 `/`**에서만 동작한다(`command/field/typed-slash.js`가 마지막 하나를 기억한다). Esc로 닫은 `/`는 잊고, 이어 쳐도·이름 뒤 Enter를 쳐도 아무것도 하지 않는다. 이 검사는 엔진이 하므로 기능은 신경 쓰지 않는다.
  - 테스트 스크립트에서 명령어를 테스트할 때는 `page.keyboard.type`으로 `/`를 친다. `innerHTML`·`value`로 넣은 `/명령어`는 동작하지 않는다.
- 명령어 이름은 영문 소문자로 하고, 한글 자판 상태로 친 글자(`yt` → `ㅛㅅ`)는 받지 않는다. 한글 이름은 유튜브(`/유튜브`)·트위터(`/트위터`)·환율(`/환율`)·설정(`/설정`)처럼 정한 명령어에만 별명(`aliases`)으로 둔다.

### 명령어 등록

다른 스크립트는 명령어를 기능의 `run()`에서 `client.registerCommand(정의, signal)`로 **한 번** 등록한다(엔진 안 명령어 `/settings`는 `command/index.js`의 `registerCommand`). 기능이 실행되는 페이지에서만 등록되므로 그 페이지에서만 보인다. 정의 스펙(`CommandDef`)은 `arca-command-client`(`packages/arca-command-client/src/index.js`)에 있고, 엔진 쪽 스펙(아카커맨드 `command/registry.js`)과 같다.

- 정의의 함수(`suggest`·`enter`·`pick`·`run`·`picture`)는 기능 쪽에 남고 아카커맨드가 메시지로 호출한다(`command/bridge.js`). 그래서 **후보(`Candidate`)·`value`·결과는 JSON으로 옮길 수 있는 값**만 쓴다(함수·DOM·Map 금지, `value`를 비교할 때도 같은 객체라고 기대하지 않는다). `suggest`는 Promise를 돌려줘도 된다.

- **기능은 입력 필드의 키를 직접 받지 않는다.** 키·한글 조합·직접 친 `/`·옵션 바·명령어 목록·후보 목록·그리드·두 번째 단계·텍스트 바꾸기는 입력 필드 핸들러(`command/field/index.js`)가 한 피커로 맡는다. 기능은 아래 콜백으로 무엇을 보일지·무엇을 할지만 정한다. 엔진에 없는 동작이 필요하면 기능에서 키를 받지 말고 엔진(스펙)을 넓힌다.
- `places`: 쓸 곳. `body`(본문 등 HTML을 넣는 필드), `comment`(댓글창 등 텍스트만 넣는 필드), `palette`(명령어 팔레트). 기능 정의의 `places`에도 같게 적는다.
- `description`은 입력 필드 명령어 목록의 설명, `paletteDescription`은 명령어 팔레트에서만 다르게 보일 설명이다. `glyph`는 명령어 목록의 이모지.
- `usage`는 입력 필드에서 이름을 끝까지 쳤을 때 상태 표시줄에 보일 사용법이다. 받는 것은 `args`로 앞에 붙여 보이므로(`command-line.js`의 `usageText`) `usage`에는 그 밖의 것(`Enter 그리드 피커` 등)만 쓰고 `<이름>` 같은 표기는 쓰지 않는다. 명령어 팔레트에는 보이지 않는다.
- 자동 완성: 인자 없이 이름 뒤 Enter로만 실행하는 명령어(`/d`·`/settings`)는 `noArgs: true`(목록에서 고르면 이름을 채우고 바로 `enter`), 인자 없이 `/<이름>`만으로도 되는 명령어(`/e`·`/tw`의 그리드 피커, `/cc`의 기준 환율)는 `optionalArgs: true`(**공백 없이** 이름만 채움), 둘 다 아니면 `/<이름> `까지 채워 인자를 이어 치게 한다. 플래그를 채울 때도 값을 받는 플래그이거나 인자가 꼭 필요한 명령어일 때만 뒤에 공백을 넣는다. 명령어 팔레트의 Tab 자동 완성도 인자가 없는 명령어(`suggest`·`args`가 없는 것)는 공백을 넣지 않는다.
- `suggest({ args, flags, view })`: 후보. `view`는 `list`(입력 필드에서 인자를 치는 동안·Enter로 연 목록), `grid`(그리드. `args`가 검색어), `palette`(명령어 팔레트). 후보 배열(`Candidate`: `label`·`detail`·`chip`·`hit`·`glyph`·`picture`·`value`·`options`), 그리드에서 검색어가 없을 때 그룹으로 나눈 후보 `{ groups }`, 후보 대신 보일 힌트 `{ hint }` 중 하나를 돌려준다. 입력 필드에서는 인자를 공백 없는 토큰 하나로 치는 동안만 호출한다(뒤에 공백을 치면 닫힌다).
- `enter`: 입력 필드에서 인자 없이 Enter를 쳤을 때(`/tw`, `/tw -g`, `/tw `). `'list'`는 인자 없는 `suggest` 결과를 목록으로(`/cc` 기준 환율, `/cut` 상태), `'grid'`는 검색창과 그리드(`/e`·`/tw`), 함수면 그것을 호출한다(`/d` 에디터, `/settings`). 이름만 친 동안에는 어느 명령어도 자기 목록을 띄우지 않고 명령어 목록이 같은 모양으로 보인다.
- `pick(choice, ctx)`: 입력 필드에서 후보를 골랐을 때. `run({ args, flags, choice })`: 명령어 팔레트에서 실행했을 때(팔레트를 닫은 뒤).
- `enter` 함수와 `pick`은 할 일을 **값으로 돌려준다**: `{ write: 문자열 | { html, text } }`(명령어 텍스트를 바꿔 쓰기. html은 본문, text는 댓글창), `{ remove: true }`(지우기. 본문에서 줄이 비면 이어 쓸 수 있게 `<br>`을 되살린다), `{ open: 'list' | 'grid' }`. Promise여도 된다. 명령어 텍스트가 그 사이 바뀌었으면 엔진은 쓰지 않는다.
- 입력 필드를 직접 다뤄야 하는 경우(대화문 에디터처럼 그 자리에 표를 넣기)에만 `enter`·`pick`이 **호출된 그때(동기로)** `ctx.target()`을 호출해 명령어 텍스트의 위치(`field`·`node`·`start`·`end`·`intact()`·`remove()`·`caretToEnd()`)를 받는다. 페이지 DOM은 스크립트끼리 함께 보므로 그 뒤로는 DOM을 직접 고친다. 에디터에 넣기·실행 취소 단계는 `client.insertHtml`·`client.saveUndo`로 한다(에디터는 아카커맨드가 안다). 엔진 쪽 `FieldContext`의 `spot`·`write()` 등은 엔진 안 명령어(`/settings`)만 쓴다.
- 후보를 고른 뒤 한 번 더 골라야 하면(예: 멤버의 서브 계정) 후보에 `options`를 넣는다. 둘 이상이면 고를 때 목록이 그것으로 바뀌고(그리드에서 왔으면 명령어 아래 목록으로), Esc는 앞 단계(목록이나 그리드)로 돌아간다. `pick`·`run`에는 고른 두 번째 단계 후보가 온다.
- 목록을 둔 채 고르는 동작(트위터 열기 등)은 `list.ctrlEnter`에 설명을 적으면 Ctrl+Enter로 `pick(choice, { ctrl: true })`를 호출하고 목록을 닫지 않는다. 없으면 Ctrl+Enter는 사이트에 넘어간다(댓글 등록 등).
- `list`: 입력 필드 목록·그리드의 문구. `title`(접근성), `placeholder`(그리드 검색창), `empty`(후보가 없을 때), `verb`(상태 표시줄의 `Enter 첫 후보 <verb>`, 기본 `넣기`).
- 후보가 서버 데이터에 달렸으면(`/cc`의 환율, 멤버 목록) `registerCommand`가 돌려준 `refresh()`를 데이터를 받은 뒤 호출한다. 열려 있는 목록·그리드·팔레트를 다시 맞춘다.
- 후보에 이모지가 아닌 이미지(멤버 프로필 사진 등)를 그리려면 후보의 `picture`에 이미지를 찾을 문자열(예: 사진 주소)를 넣고, 정의의 `picture(key) → Promise<Blob | null>`가 이미지를 준다(메시지로는 base64로 간다). 엔진이 받아서 그리고(`command/ui/picture.js`, 같은 키는 한 번만 받는다), 받기 전·받지 못하면 `glyph`의 첫 이모지를 둔다.

### 플래그(옵션)와 받는 것

- 플래그는 `-[a-z]`로 쓰고 **이름 바로 뒤에만** 둔다. 묶어 쓰기(`-gs`)와 값 받기(`-n 3`, 묶음에서는 마지막 글자만)를 받고, `--` 뒤는 인자다. 문법과 파서는 `command/command-line.js` 한 곳에만 두고, 기능이 플래그를 직접 정규식으로 읽지 않는다. 기능은 `suggest`·`ctx`·`run`의 `flags`(친 플래그)·`args`(플래그를 뺀 인자)로만 받는다.
- 명령어 정의에 `flags: [{ key, description, value? }]`를 적으면 팔레트 목록·명령어 목록이 이것만 보고 플래그 목록과 옵션 바의 칩(`-g`)을 그린다. `-`를 치는 동안(`/tw -`·`/tw -g`, 공백 전)은 더 쓸 옵션을 고르게 하고, 잘못 썼으면 후보 대신 힌트를 보이고 실행하지 않는다.
- 옵션 안내는 상태 표시줄에 쓰지 않고 **옵션 바**(`command/ui/flag-line.js`, 목록과 상태 표시줄 사이)에 칩으로 보인다(`command-line.js`의 `flagLine`). 칩에는 텍스트(`-g`, `-n <개수>`)만 쓰고 설명은 `-`를 친 뒤의 옵션 목록에만 둔다. 인자를 받는 명령어는 정의에 `args: { label: '검색어', type: '이름 | 기수 | 별명' }`를 적어 옵션 아래 줄에 `검색어 [이름 | 기수 | 별명]`처럼 보이게 한다. 화면에는 '인자'라는 말을 쓰지 않는다(코딩을 모르는 사람에게 어려운 말이다). `label`은 명령어마다 하는 일(검색어·금액·장수)로, `type`은 넣을 것(이름 | 기수 | 별명, 예: 1500원, 숫자)으로 괄호 없이, 여러 가지는 ' | '로 나눠 쓴다. 잘못 쓴 오류 메시지도 옵션 바에 두고, 상태 표시줄은 다음에 칠 것과 키만 보인다. 없는 옵션(`-x`)은 오류로 막지 않고 무시한 채 실행하며, 옵션 바의 경고색 칩으로만 알린다(`unknown`). 실행을 막는 오류는 두 번 쓴 옵션·값이 빠진 옵션뿐이다.
- 이름(과 옵션) 뒤에 공백을 친 인자 입력 단계(`/tw `)에서는 목록이 닫히지 않고 상태 표시줄에 `${args.label} 입력 · ${usage}`(예: `검색어 입력 · Enter 그리드 피커`)를, 옵션 바에 옵션을 더 쓸 수 있는지를 보인다. 이 단계의 Enter도 `enter`다.
- 플래그가 없는 명령어는 이름 뒤 텍스트를 모두 인자로 본다.
- 세부 설정을 한 번만 바꿔 쓰는 용도(예: `/tw -g` 졸업 멤버도 검색)에 쓴다. 설정과 같은 값이면 아무것도 바꾸지 않고 오류로도 보지 않는다.

## 화면(UI) 규칙

사이트 위에 띄우는 화면(명령어 팔레트·피커·설정 화면·토스트, 다른 스크립트의 대화문 에디터 등)의 규칙이다. 세 스크립트가 같은 규칙을 따르고, 다른 저장소의 AGENT.md에도 같은 절이 있다(이 저장소의 것이 원본). 홀로어시스트의 대화문 명령어(`/d`, `src/features/dialogue-command/`)를 다듬으며 정한 것이 기준이므로, 헷갈리면 그 코드를 본다. 새 화면은 처음부터 따르고, 기존 화면은 고칠 때 맞춘다. Shadow DOM·`stopKeyLeaks` 규칙은 "빌드 구조"에 있다.

### 색·글꼴

- 색은 `--aha-*` 변수로만 쓴다. 변수의 밝은 값·어두운 값은 **`arca-command-client`의 `THEME_CSS`(`packages/arca-command-client/src/theme.js`) 한 곳에만** 두고, 화면은 Shadow DOM 스타일 맨 앞에 붙인다(`<style>${THEME_CSS}${css}</style>`. 아카커맨드는 `arca-command-client/theme`에서, 기능 쪽은 `arca-command-client`에서 가져온다). 화면 CSS의 `:host`에는 색 변수·`all`·`color-scheme`을 다시 쓰지 않고, 색이 아닌 값(피커의 `--aha-cols` 등)만 둔다. 호스트의 `data-theme`은 **열 때마다** 정한다: 기능의 화면은 `client.isDark()`, 아카커맨드의 화면은 `isDarkPage()`(`site/theme.js`). 열려 있는 동안의 변경은 아카커맨드(`host.js`)가 호출한 `followSiteTheme()`이 공개 속성(`data-arca-command`)이 달린 호스트를 모두 찾아 바꾸므로, 호스트에는 반드시 이 속성을 단다(기능은 `client.hostAttribute`로 단다. 화면이 따로 감시하지 않는다). 명령어 엔진의 화면은 엔진의 `createHost`·`applyHostTheme`(`command/config.js`)로 같은 일을 하고, 속성 이름과 `isDark`는 `host.js`가 `startCommands`로 넘긴다.
- 그래서 이름이 같은 변수는 어느 스크립트의 화면에서나 같은 값이다. 쓰임이 다르면 값을 바꾸지 말고 변수를 나눈다(예: 대화상자 `--aha-shadow`, 플로팅 목록 `--aha-shadow-float`).

  | 변수 | 쓰는 곳 |
  | --- | --- |
  | `--aha-bg` / `--aha-fg` | 대화상자·플로팅 목록의 배경·텍스트 |
  | `--aha-sub` | 설명·안내문·흐린 텍스트 |
  | `--aha-border` | 테두리·구분선 |
  | `--aha-field` | 입력 필드·선택 항목·`kbd`의 바탕 |
  | `--aha-side` | 설정 화면 왼쪽 목록의 바탕 |
  | `--aha-hover` | 마우스를 올리거나 포커스한 항목의 바탕 |
  | `--aha-active` | 강조(지금 고른 것·포커스한 항목의 테두리·✓) |
  | `--aha-chip` | 후보 줄의 칩(맞은 별명 등) 바탕 |
  | `--aha-on` / `--aha-track` | 켜짐 표시·스위치 / 꺼진 스위치의 바탕 |
  | `--aha-warn` | 경고 안내문 |
  | `--aha-dim` | 대화상자 뒤를 어둡게 |
  | `--aha-shadow` / `--aha-shadow-float` | 대화상자의 그림자 / 커서 아래 플로팅 목록(피커)의 옅은 그림자 |
  | `--aha-bubble` / `--aha-bubble-fg` | 대화문 에디터의 대사 필드 (글에 들어가는 말풍선과 같은 반투명 파랑 / `--aha-fg`) |

- 사이트 테마 판별은 `isDarkPage()` 한 곳에서만 한다(`<html>`의 `theme-dark`·`theme-light` 클래스를 먼저 보고, 없으면 배경 밝기). 기능 쪽은 그 결과를 `client.isDark()`로 받는다(아카커맨드가 바뀔 때마다 알린다). 화면이 `prefers-color-scheme`이나 사이트 클래스를 직접 보지 않는다.
- `all: initial`과 `color-scheme`(밝게·어둡게)도 `THEME_CSS`가 정한다. `all`은 `color-scheme`을 되돌리므로 화면 CSS에서 `:host`에 `all`을 다시 쓰지 않는다.
- 사이트 테마를 알 수 없는 화면(아카커맨드가 없을 때 뜨는 안내 배너)은 색을 직접 쓰지 않고 호스트에 `data-theme="dark"`를 고정으로 달아 어두운 값을 쓴다.
- 새 색이 필요하면 값을 직접 쓰지 말고 `THEME_CSS`에 변수를 더하고, 어두운 값도 함께 정한다. placeholder 같은 작은 곳도 고정 색 대신 변수(`--aha-sub` 등)를 쓴다.
- **글에 넣는 내용**(대화문 표처럼 본문에 저장되는 HTML)은 보는 사람의 사이트 테마를 알 수 없고 저장 뒤에는 inline style만 남는다. 그래서 글자색을 정하지 않아 사이트 글자색을 따르게 하고, 배경은 반투명(`rgba(…)`)으로 두어 페이지 배경이 비치게 하며, 흐린 텍스트는 색 대신 `opacity`로 옅게 한다. 에디터 안의 미리보기·입력 필드도 같은 값을 써서 쓸 때와 넣은 뒤의 모양을 맞춘다.
- `:host`는 `all: initial`이라 글꼴·색이 물려받아지지 않는다. 대화상자 밖(backdrop 바로 아래 등)에 따로 띄우는 요소는 `font: 13px/1.4 system-ui, sans-serif`와 `color`를 직접 정한다.

### 포커스·강조

- 누를 수 있는 것은 `:hover`와 `:focus-visible`을 같은 모양(`border-color: var(--aha-active)` 또는 `--aha-border`, `background: var(--aha-hover)`, `outline: none`)으로 둔다.
- 목록에서 지금 값은 `aria-selected='true'`로 표시하고 `--aha-active` 글자색(필요하면 ✓)으로 보인다.
- 따로 숨어 있다 나타나는 작은 아이콘 버튼(✎ 등)보다 **보이는 것 자체를 누르게** 한다(예: 대화문 줄의 이모지를 누르면 멤버 선택, 이름을 누르면 이름 고치기). 그 요소는 `button`으로 만들어 키보드로도 닿게 한다.

### 키보드

- 마우스로 되는 것은 모두 키보드로도 된다. 목록·메뉴를 열면 포커스를 그 안(지금 값, 없으면 첫 항목)에 두고, 닫으면 연 자리(대사 필드 등)로 돌려준다.
- 버튼의 Enter·Space는 `onKeyDown`에서 직접 `click()`한다. `stopKeyLeaks`가 window에서 키 이벤트를 끊으면 Firefox는 버튼의 기본 동작을 실행하지 않기 때문이다.
- 고르는 목록(새로 만들지 고칠지 선택, 줄의 멤버 목록 등)의 키는 같게 둔다: ↑↓·Tab으로 옮기고 끝에서 반대쪽 끝으로 돌며, Enter·Space로 고르고, 숫자 1~9로 그 번째를 바로 고르며, Esc·바깥 클릭으로 닫는다. 숫자로 고를 수 있으면 항목에 그 번호를 보인다.
- 대화상자가 열린 동안 Tab은 대화상자 안에서만 돈다(밖의 사이트 요소로 포커스가 나가지 않게).
- Esc는 **가장 안쪽에 열린 것부터** 하나씩 닫는다(메뉴 → 이름 고치기 필드 → 피커 → 대화상자). 고친 내용이 있는 대화상자는 Esc를 한 번 더 눌러야 닫히고, 그때 안내문에 경고를 보인다. 닫으면 커서를 명령어 뒤로 돌려준다.
- 입력 필드의 평소 키(←→, Shift+Enter 줄바꿈 등)는 그대로 두고, 화면 전용 동작은 수정 키 조합이나 기능 키에 둔다(예: Shift+←→ 멤버 바꾸기, F2 이름 고치기, F3 목록 열기). Tab·Shift+Tab은 필드 사이 이동으로만 쓰고 값을 바꾸는 데 쓰지 않는다. 처음·마지막 필드에서는 화면 밖으로 나가지 않게 그 자리에 둔다.
- 브라우저 기본 동작이 있는 키(F3 찾기 등)를 쓰면 `preventDefault()`한다. 한글 조합 중인 키(`e.isComposing`, `keyCode === 229`)는 처리하지 않는다(필요하면 `platform/ime-keys.js`).
- Ctrl+Enter는 어느 단계에서든 "넣기·다음"처럼 그 화면의 주 동작이다.

### 안내문

- 대화상자 아래 안내문(`.hint`)에는 **그 단계에서 쓸 수 있는 키**를 `<kbd>` 키 모양 + 짧은 설명으로 보인다(홀로어시스트 `dialogue-command/editor.js`의 `showHint`처럼 `[키, 설명]` 목록으로 받아 그리고, `Ctrl+Enter`처럼 +로 이은 키는 나눠 그린다). 단계가 바뀌면 안내문도 바꾼다. 키가 많으면 버튼 옆이 아니라 버튼 위 한 줄로 따로 둔다.
- `kbd` 모양은 홀로어시스트 `dialogue-command/style.css`의 `.hint kbd`(테두리, 아래 테두리 2px, `--aha-field` 바탕, 11px)와 같게 한다.
- 키를 바꾸면 안내문과 파일 헤더 주석을 함께 고친다.

### 목록·피커를 리렌더할 때

- 항목을 고르거나 빼서 목록을 리렌더해도 **스크롤·포커스·강조를 그대로 둔다.** 리렌더 전 `scrollTop`을 저장했다 되돌리고, 강조만 되살릴 때는 `setActive(i, false)`처럼 스크롤을 옮기지 않는다. 검색해서 고른 경우만 처음 목록으로 돌아간다.
- 여러 개를 차례로 고르는 목록은 고른 뒤에도 닫지 않고 검색어만 비우며, 이미 고른 것은 목록에서 빼고, 커서를 고른 것의 다음 항목(마지막이면 이전)에 둔다.
- 피커를 띄운 쪽 화면을 누르는 동안 피커를 닫지 않아야 하면 피커(`command/ui/picker`)의 `keepOpen(path)`를 쓴다. 누른 요소가 리렌더되어 사라지면 포커스가 갈 곳을 잃으므로, 그 `mousedown`은 `preventDefault()`해 포커스를 검색창에 남긴다.
- 플로팅 피커·목록의 위치는 **열 때 정하고**, 내용이 늘어도 따라 움직이지 않는다. 그 위 영역(고른 멤버 칩 등)은 높이를 정해 두고 넘치면 안에서 스크롤하며, 새로 더한 것이 보이게 끝으로 내린다.
- 작은 메뉴는 대화상자에 잘리지 않게 `position: fixed`로 누른 요소 바로 아래(공간이 없으면 위)에 띄우고, 화면 가장자리를 넘지 않게 맞춘다.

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
- 사이트 위에 띄우는 UI(팝업 등)는 Shadow DOM 안에 만들고, 스타일은 `import css from './style.css?inline'`로 문자열을 받아 그 안에 넣는다.
  - 호스트에는 반드시 `stopKeyLeaks(host, onKeyDown)`(`platform/dom.js`)를 건다.
  - 이 헬퍼는 `keydown`·`keyup`·`keypress`를 window capture에서 끊는다. 대신 이벤트가 안쪽 요소까지 내려가지 않으므로 **Shadow DOM 안 요소에 keydown 핸들러를 붙이지 말고** `onKeyDown`에서 `e.composedPath()[0]`로 대상을 구분해 처리한다. 버린 뒤에는 돌려받은 함수를 호출해 핸들러를 뗀다.
- 버전은 `packages/arca-command-core/package.json` 버전을 그대로 쓴다(빌드 시각 등을 붙이지 않는다). 올리는 시점은 "작업 방식"을 따른다.
- 빌드 대상: `chrome117`, `firefox130`. 이보다 새로운 문법·API는 쓰지 않는다.
- 두 빌드 파일이 서로 지우지 않도록 `emptyOutDir: false`를 유지한다.

| 명령 | 결과 |
| --- | --- |
| `pnpm dev` | 아카커맨드 개발 서버(3200). **사용자가 직접 띄우는 서버**. 테스트 클라이언트는 `pnpm --filter arca-command-test dev`(A, 3230)·`dev:b`(B, 3231). 디버그 빌드로 동작. 브라우저를 띄우지 않는다(`server.open: false`) |
| `pnpm dev:test` | **자동화 테스트용** 개발 서버. `tools/scripts.mjs`의 스크립트(아카커맨드·테스트 클라이언트 A·B, 적어 둔 다른 저장소 스크립트)의 서버를 3201부터 빈 포트(사용자 포트는 건너뜀)에 띄우고 포트를 `node_modules/.cache/aha-dev-test.json`에 적는다(`tools/dev-test.mjs`). 하나가 끝나면 모두 내린다. `status`·`stop`(`pnpm dev:test:stop`) |
| `pnpm build` | 배포 빌드 → `packages/arca-command-core/dist/ArcaCommand.user.js`·`ArcaCommand.meta.js` |
| `pnpm build:debug` | 디버그 빌드 → `packages/arca-command-core/dist/ArcaCommand.debug.user.js` |
| `pnpm test` | 유닛 테스트("유닛 테스트"). `pnpm test:watch`는 고칠 때마다 다시 돌린다 |

## 배포

- GitHub Actions(`.github/workflows/release.yml`)가 `main`에 올라올 때마다 `packages/arca-command-core/package.json`의 버전을 보고, 그 버전의 Release(태그 `v<버전>`)가 없으면 빌드해 Release를 만든다. 올리는 파일은 `ArcaCommand.user.js`·`ArcaCommand.meta.js`·`LICENSE`다. 이미 있으면 아무것도 하지 않는다.
- 사용자는 `https://github.com/ArcaCommand/arca-command-core/releases/latest/download/<파일>`로 설치·업데이트한다. 그래서 새 Release가 곧 최신 버전이 된다. Release를 손으로 만들거나 지우지 않는다.
- `arca-command-client`는 `.github/workflows/publish-client.yml`이 `main`에 그 패키지가 바뀌어 올라올 때 `packages/arca-command-client/package.json`의 버전을 보고, npm에 그 버전이 없으면 올린다. 버전에 `-`가 들어가면(`0.2.0-beta.1`) `latest`가 아니라 `next` 태그로 올린다.
  - 인증은 npm의 Trusted Publisher(OIDC)로 하고 토큰을 두지 않는다. npm 패키지 설정에 등록한 워크플로 파일 이름과 같아야 하므로 `publish-client.yml`의 이름을 바꾸면 npm 쪽 설정도 바꾼다.
  - 손으로 `npm publish`하지 않는다. 같은 버전은 다시 올릴 수 없다.
  - 메시지 프로토콜을 하위 호환되지 않게 바꾸면(`PROTOCOL`을 올리면) major(0.x 동안은 minor)를 올린다.
- 배포 시점은 사용자가 정한다("작업 방식"의 버전 규칙).

## 테스트 클라이언트 (`packages/test-client`)

아카커맨드를 다른 저장소 없이 테스트하려고 둔 클라이언트 스크립트다. 배포하지 않고(`pnpm build`에도 들지 않는다), 테스트 서버로 테스트 브라우저에만 설치한다.

- 기능 쪽 스크립트와 같은 구조(`main.js`·`client.js`·`settings/`·`features/`, 메뉴·안내 배너·디버그 게이트)를 가진다. 변형(A·B)은 `vite.config.js`·`vite.config.b.js`(공통 `vite.shared.js`)의 `__TEST_VARIANT__`로 나뉘고, 이름·id·로그 접두어는 `src/variant.js`에 있다.
- A의 명령어는 `arca-command-client`의 기능을 하나 이상씩 쓴다: `/tlist`(목록·옵션·별명·Ctrl+Enter·팔레트 run·세부 설정), `/tgrid`(그리드·그룹·후보 이미지·두 번째 단계), `/tasync`(힌트·Promise 후보·refresh), `/tresult`(write·remove·open·Promise 결과), `/ttarget`(target·insertHtml·saveUndo), `/tpanel`(기능의 화면·THEME_CSS·테마 따라가기), `/tupload`(upload·진행 토스트), `/thost`(toast·removeToast·openSettings·status·supports). 의존 모듈 `test-module`(공통 설정으로 넘기는 동작 버튼·세부 설정)을 `requires`로 쓴다. 기능 `test-library`는 라이브러리 `arca-command-test/calc`를 제공한다(`provide`). B는 `/tb`와, A의 라이브러리를 쓰는 `/tbl`(`use`·`info.requires`)이다.
- **`arca-command-client`나 엔진에 기능(호스트 서비스·명령어 스펙·결과 값·설정 화면 항목 등)을 더하면 유닛 테스트를 먼저 더한다.** 그 기능이 사이트·입력 필드·화면에 닿으면(아래 "언제 브라우저 테스트까지 돌리나") 테스트 클라이언트에 그것을 쓰는 곳을 더하고 `tools/browser/command-check.mjs`에도 테스트를 더한다.
- 테스트 명령어 이름은 `t`로 시작한다. 기능 쪽 스크립트의 실제 명령어 이름을 쓰지 않는다.

## 유닛 테스트 (`packages/*/test/`)

브라우저 없이 Node에서 도는 Vitest 테스트다(`pnpm test`, 몇 초). 고칠 때마다 먼저 이것을 돌린다.

- 테스트 파일은 그 패키지의 `test/` 아래에 `src/`와 같은 폴더 구조로 `*.test.js`로 둔다. 설정은 루트 `vitest.config.js` 한 곳이다.
- 빌드 상수는 디버그 빌드 값으로 들어가고, `$`(GM API)는 메모리에 값을 두는 가짜 모듈(`tools/test/gm.js`, `gmReset()`)로 바뀐다.
- DOM이 필요한 파일만 맨 위에 `// @vitest-environment happy-dom`을 쓴다. happy-dom에는 레이아웃(`getBoundingClientRect`)이 없고 contenteditable의 선택 영역이 불완전하다.
- 메시지 왕복은 `test/command/bridge-harness.js`의 `useBridgeHarness()`로 호스트(`startBridge`)와 클라이언트(`createClient`)를 한 창에 띄워 테스트한다. 레지스트리는 진짜를, 설정 화면·라이브러리 안내 배너는 받은 것만 기록하는 가짜 모듈(`bridge-mocks.js`, `vi.mock`)을 쓴다. 페이지 스크립트가 보낼 날 메시지(사칭·다른 프로토콜 버전·옛 호스트)는 `h.raw`로 보낸다. 옛 아카커맨드는 브라우저 테스트처럼 사이트 localStorage(`arca-command:debug-hide-service`)로 모킹한다.
- 모듈 안에 상태가 있는 곳(레지스트리·`config.js`)은 테스트마다 `AbortController`로 등록을 거두거나 하네스의 `afterEach`가 정리한다. 테스트끼리 등록이 남지 않게 한다.
- 입력 필드 명령어는 `test/command/field-harness.js`의 `useFieldHarness()`로 댓글창(textarea)에 키와 `input` 이벤트(`insertText`)를 보내 엔진의 키 처리·직접 친 `/` 검사·피커를 그대로 돌린다. `type`·`press`는 한 틱을 기다린다(엔진은 `suggest` 결과를 Promise로 받아 그린다). happy-dom에 없는 `document.execCommand`는 `false`를 돌려주는 가짜로 두어 엔진의 대체 경로를 탄다. 본문(contenteditable)은 브라우저 테스트가 맡는다.
- 명령어 팔레트·설정 화면은 실제 모듈(`setupCommandPalette`·`setupSettings`·`registerSettings`)로 띄우고 섀도 루트의 DOM을 읽고 누른다. 키는 안쪽 요소에서 `composed: true`로 보낸다(`stopKeyLeaks`가 window capture에서 받는다).
- 사이트·DOM을 읽는 함수에서 판단하는 부분은 순수 함수로 나눠 테스트한다(예: `readFieldCommand` → `matchFieldCommand`).
- 테스트를 더했으면 그 테스트가 지키는 코드를 일부러 틀리게 바꿔 실패하는지 한 번 확인하고 되돌린다.

### 언제 브라우저 테스트까지 돌리나

- 명령어 엔진의 판단·프로토콜·브리지·설정 값 흐름만 고쳤으면 `pnpm test`와 `pnpm build`까지만 한다.
- 다음을 고쳤으면 `pnpm browser:test`(smoke, 10초 남짓)도 돌린다. 고친 곳이 `basic`·`scenarios`·`library`에만 있는 검사에 닿으면 그 묶음도 돌린다.
  - `site/`·`host.js`(아카라이브 페이지·에디터·업로드·테마)
  - 입력 필드의 커서·텍스트 바꾸기(`field/text-field.js`·`typed-slash.js`)·한글 조합(`platform/ime-keys.js`)
  - 화면이 보이는 모양·위치(피커·팔레트·설정 화면·토스트의 CSS, Shadow DOM, `stopKeyLeaks`)
  - 유저스크립트 헤더·빌드 설정·Tampermonkey에 따라 달라지는 것(GM API, Firefox 샌드박스)
- 배포하려고 `main`에서 패키지 버전을 올릴 때는 그 전에 두 브라우저로 `pnpm browser:test all`을 돌린다(1분 남짓). 기능 브랜치를 `main`에 머지할 때는 위 기준대로만 돌린다.
- 브라우저 테스트에는 유닛 테스트가 확인하는 것(플래그 문법·버전 비교·라이브러리 호출의 오류·시간 초과·사칭 막기, 입력 필드·팔레트·설정 화면의 키와 그리기 등)을 다시 넣지 않는다. 아카라이브 페이지(본문 에디터·업로드·테마), Tampermonkey(샌드박스·실제 HMR), `host.js`가 연결하는 것, 실제 레이아웃만 넣는다.
- 브라우저 테스트는 고정 시간을 기다리지 않고 `until`·`settled`로 조건(로그·DOM)을 기다린다. 안내 배너가 뜨지 않는 것을 볼 때만 배너의 대기 시간만큼 기다린다.

## 브라우저 테스트 (`tools/browser/`)

유닛 테스트로 확인할 수 없는 것(위 "언제 브라우저 테스트까지 돌리나")은 실제 아카라이브 페이지에서 확인한다. Tampermonkey를 설치해 둔 **이 프로젝트 전용 프로필**의 Chrome·Firefox를 puppeteer-core로 조작한다.

### 브라우저와 연결

- 프로필(브라우저 데이터)은 저장소 밖 `~/.browser-test-profiles/arcaholoassistant/{chrome,firefox,downloads}`에 있다 (AfterClip 테스트 프로필과 같은 폴더. `AHA_PROFILES` 환경 변수로 바꿀 수 있다). 도구 스크립트만 저장소에 둔다.
- 브라우저는 puppeteer.launch가 아니라 실행 파일을 직접 띄우고 디버그 포트로 붙는다(Chrome 9335, Firefox 9336). 다른 프로젝트의 테스트 브라우저(AfterClip 9333/9334)와 같이 떠 있어도 된다.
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
- 테스트 서버는 포트를 빈 순서대로 고르므로, 테스트 프로필에 다른 저장소가 설치한 개발 스크립트가 같은 포트를 가리키고 있으면 그 스크립트가 이 저장소의 코드를 받아 두 번 돈다. `browser:check`에서 같은 스크립트의 `로드됨`이 두 번 보이면 그쪽 스크립트를 Tampermonkey에서 끄거나 지운다.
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

| 명령 | 결과 |
| --- | --- |
| `pnpm browser:chrome start [url...]` | 테스트 Chrome 띄우기 (`status`: 탭·락, `stop`) |
| `pnpm browser:firefox start [url...]` | 테스트 Firefox 띄우기 (`status`: 탭·락, `stop`, `restart`) |
| `pnpm browser:install [--firefox] [--only=<id>,…]` | 테스트용 개발 서버(`dev:test`)의 스크립트를 Tampermonkey에 설치·업데이트 (아카커맨드 먼저). 다른 작업 폴더가 락을 잡고 있으면 하지 않는다 |
| `pnpm browser:test [--firefox] [smoke | basic | scenarios | library | all]` | 테스트 클라이언트로 아카커맨드를 실제 페이지에서 테스트(`tools/browser/command-check.mjs`, 끝에 묶음마다 걸린 시간). smoke(인자가 없을 때): 두 스크립트가 샌드박스를 넘어 이어지는지(팔레트·라이브러리 호출)·설정 화면·기능의 화면과 테마, 본문의 목록·그리드·후보 이미지·target·insertHtml·업로드, 댓글창, 아카커맨드 없음 안내 배너. basic: smoke에 더해 새 버전 확인(`host.js` → GitHub)·드롭다운이 화면 안에 놓이는지·본문 remove. scenarios: 아카커맨드 없음(안내 배너·닫기·다시 보지 않기)·지연 로드, 프로토콜 버전이 다른 스크립트(`host.js`의 알림)·아카커맨드(안내 배너). library: 끄면 안내 배너, 실제 HMR 재등록(테스트 중에 소스 파일 끝에 빈 줄을 더했다 되돌린다), 제공 쪽 없음·늦게·버전 불일치·옛 아카커맨드의 안내 배너. all: basic·scenarios·library. 언제 돌리는지는 "언제 브라우저 테스트까지 돌리나" |
| `pnpm browser:check [--firefox] [url] [초]` | 페이지를 열어 스크립트의 로그(`[ArcaCommand]`·`[HoloAssist]`·`[ArcaEssential]`, 스크립트마다 몇 줄인지도)와 스크립트 오류를 출력 (`--keep`, `--all-errors`). 같은 주소의 탭이 열려 있으면 새 탭 대신 그 탭을 새로 고친다. 브라우저가 꺼져 있으면 띄운다(닫지 않는다). `--keep`이면 연 탭도 닫지 않는다 |
| `pnpm browser:stop [--chrome \| --firefox] [--force]` | 테스트 브라우저 닫기 (기본은 둘 다, 꺼져 있으면 건너뜀, 다른 작업 폴더가 락을 잡았으면 `--force` 없이는 건너뜀) |

## 코드 규칙

- 빌드 상수는 `define`으로 주입된다: `__BUILD_VERSION__`, `__DEBUG_BUILD__`, `__REPO_URL__`(저장소 주소, `userscript.meta.js`의 `REPO`). 사용하는 파일 맨 위에 `/* global __BUILD_VERSION__, __DEBUG_BUILD__ */`처럼 쓰는 것만 선언한다.
- 콘솔 출력은 `console.*`를 직접 쓰지 않고 `platform/log.js`를 쓴다. `log()`는 디버그 빌드에서만 출력되고, `error()`는 배포 빌드에서도 출력된다. 둘 다 스크립트 이름 접두어(`[ArcaCommand]`·`[HoloAssist]`·`[ArcaEssential]`)가 붙는다.
- 로그 외의 디버그 전용 코드는 `if (__DEBUG_BUILD__) { ... }` 안에 둔다. 배포 빌드에서는 이 분기가 통째로 빠진다.
- 테스트에서 스크립트가 늦게 뜨거나 없는 것을 모킹할 때는 디버그 빌드의 `platform/debug-gate.js`(`debugGate(id)`, 사이트 localStorage `arca-command:debug-start:<id>`에 `'off'` 또는 ms)를 쓴다. 테스트가 끝나면 그 값을 지운다.
  - 옛 아카커맨드는 디버그 빌드의 사이트 localStorage `arca-command:debug-hide-service`(숨길 호스트 서비스 이름, 쉼표로)로, 테스트 A가 제공하는 라이브러리 버전은 `arca-command:debug-lib-version:arca-command-test`로 모킹한다. 이것도 테스트가 끝나면 지운다.
- 주석·사용자에게 보이는 문구는 한국어로 쓴다.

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

- `withBrowser`가 붙을 때 락을 잡는다. 다른 작업 폴더가 잡고 있으면 오류를 내고 멈춘다. 그때는 다른 브라우저(Chrome ↔ `--firefox`)를 쓰거나 그 세션이 끝나기를 기다린다. 끝난 것을 확인했을 때만 `AHA_LOCK_STEAL=1`로 가져온다.
- 잡은 작업 폴더의 테스트 서버가 떠 있거나 30분 안에 썼으면 살아 있는 락으로 본다. 둘 다 아니면 버려진 락으로 보고 가져간다.
- 락은 `pnpm dev:test:stop`(이 작업 폴더의 락 모두)이나 `pnpm browser:stop`(닫은 브라우저)으로 풀린다.
- 설치 기록은 스크립트마다 남는다(`browser:install`). 락을 잡았을 때 이 작업 폴더의 테스트 서버가 띄우는 스크립트 중 다른 작업 폴더(다른 저장소 포함)가 설치한 것이 있으면 알린다. 그러면 `browser:install`로 다시 설치한다.
- 테스트 프로필과 락은 아카커맨드를 쓰는 다른 저장소와 함께 쓴다(Tampermonkey 하나에 여러 스크립트).

### 머지 충돌 줄이기

- 스쿼시 머지 전에 `main`을 rebase해 충돌을 브랜치 쪽에서 푼다.
- 여러 세션이 함께 쓰는 코드(`command/index.js`·`arca-command-client` 등)를 바꿔야 하면 그 변경을 먼저 작은 브랜치로 `main`에 넣고, 다른 세션은 rebase해 받는다. 두 세션이 같은 공용 파일을 동시에 고치지 않는다.
