# 프로토콜 · 아키텍처 상세 · 설정 화면

[AGENTS.md](../AGENTS.md)의 아키텍처·프로토콜 상세 규칙이다. 브리지, `arca-command-client`, 설정 화면, 라이브러리 중개를 수정할 때 이 문서를 따른다.

## 패키지·모듈 구조

```
packages/
├─ arca-command-client/src/ # arca-command-client. 이 패키지 밖은 import하지 않는다 (platform/도 쓰지 않는다)
│  ├─ index.js          # createClient(info, { gate, storage, common }) → { ready, status·onStatus·mismatch, supports, page, isDark, hostAttribute, registerCommand, registerTransform, common, openSettings, toast, upload, insertHtml, saveUndo, provide, use }, 스펙 타입
│  ├─ store.js          # 명령어·공통 설정 값 저장 (storage에 명령어 이름·`common:<섹션>` 키로, 기본값과 다른 것만)
│  ├─ menu.js           # setupClientMenu: Tampermonkey 메뉴를 연결 상태에 따라 `설정`·`⚠ 아카커맨드 필요`·`⚠ 아카커맨드 버전이 맞지 않음`으로
│  ├─ notice.js         # setupClientNotice: 아카커맨드가 없을 때(아카커맨드 설치 카드)·프로토콜 버전이 맞지 않거나 이어지지 못했을 때(스크립트별 목록 카드, [다시 연결]) 화면 아래 안내 (스크립트가 여럿이어도 하나)
│  ├─ theme.js          # THEME_CSS (arca-command-client/theme): 모든 화면이 함께 쓰는 색 변수와 all: initial·color-scheme. NOTICE_CSS, key-hint.js·key-leaks.js를 다시 내보낸다
│  ├─ key-hint.js       # 키 안내 (renderKeyHint·KEY_HINT_CSS): 팔레트·피커 상태 표시줄과 기능의 화면 안내문이 함께 쓰는 키 모양(kbd)
│  ├─ key-leaks.js      # 키 격리 (stopKeyLeaks): 아카커맨드와 기능의 화면이 함께 쓰는, Shadow DOM 호스트 안의 키가 사이트에 새지 않게 하는 도우미
│  ├─ protocol.js       # 메시지 프로토콜 (arca-command-client/protocol): 이벤트 이름·메시지 종류·프로토콜 버전, 파일 싣기(toWire·fromWire), PAGE, 라이브러리 이름·버전 비교(serviceScript·satisfies). compat.js를 다시 내보낸다
│  └─ compat.js         # 호환 층 (고정): announce 보내기·받기(sendAnnounce·listenAnnounce·readAnnounce), 안내 배너의 속성·줄 모양(readNoticeEntries)
├─ arca-command-core/src/ # 아카커맨드
│  ├─ main.js           # 진입점: startHost, HMR
│  ├─ host.js           # 페이지 판별, startCommands(아카라이브 입력 필드·테마·호스트 속성, 다른 스크립트에 줄 info·services), 테마 감시, Tampermonkey 메뉴 `설정`
│  ├─ command/          # 명령어 엔진. 사이트·홀로라이브·멤버를 모르고 platform/과 arca-command-client/protocol만 import한다. 밖(host.js)에서는 index.js만 쓴다
│  │  ├─ index.js       # 입구: startCommands(→ themeChanged), registerCommand·registerSettings·openSettings(엔진 안 `/settings`·메뉴용), fromWire, 스펙 타입
│  │  ├─ bridge.js      # 다른 스크립트와 연결하는 브리지: 받은 명령어를 프록시 정의로 등록하고 콜백은 메시지로 호출한다. 스크립트마다 설정 화면의 스크립트를 만든다. 클라이언트가 호출하는 기능은 services로.
│  │  │                 #   라이브러리(provide·use) 중개: 이름 주인·상태·버전·호출을 넘기고 돌려준다
│  │  ├─ library-notice.js # 필요한 라이브러리가 없거나 버전이 맞지 않을 때의 스크립트별 목록 카드 (아카커맨드가 그린다)
│  │  ├─ config.js      # startCommands로 받은 설정 (richFields·plainFields·isDark·hostAttribute·insertRich), 섀도 호스트 만들기(createHost·applyHostTheme)
│  │  ├─ registry.js    # 명령어 레지스트리 (registerCommand → { refresh }), 명령어 스펙(CommandDef: places·suggest·enter·pick·run)
│  │  ├─ transforms.js  # 입력 변환 레지스트리 (registerTransform), 스펙(TransformDef·결과 모양 확인)
│  │  ├─ command-line.js # 명령어 줄 읽기: 플래그·인자 파서 (parseArgs), 입력 필드의 `/이름 [플래그] 인자` 읽기 (readFieldCommand), 옵션 바 내용 (flagLine)
│  │  ├─ field/
│  │  │  ├─ index.js    # 입력 필드 명령어 핸들러: 키·한글 조합·명령어 목록·후보·그리드·두 번째 단계를 한 피커로 (startCommands의 fields가 참일 때)
│  │  │  ├─ text-field.js # 명령어를 바로 실행하는 입력 필드: 커서 앞 텍스트 읽기·바꾸기·위치 (readCaret → Spot). 필드의 선택자는 config에서 받는다
│  │  │  ├─ typed-slash.js # 입력 필드에서 사용자가 직접 친 `/` 기억하기 (isTypedSlash·keepTypedSlash·forgetTypedSlash)
│  │  │  └─ transform.js # 입력 변환 실행부: 사용자가 친 글자마다 등록된 변환을 불러 커서 앞 글자를 바꾼다 (field/index.js가 시작)
│  │  ├─ palette/       # 명령어 팔레트 (startCommands가 시작)
│  │  ├─ settings/      # 설정 화면 (startCommands가 시작, `/settings` 명령어도). 스크립트마다 하나(bridge가 만들어 registerSettings로 등록한다).
│  │  │                 #   명령어 뷰(스크립트 드롭다운 › 공통 설정·명령어)·라이브러리 뷰·정보 뷰(엔진과 이어진 스크립트의 버전)로 나뉜다
│  │  │                 #   화면은 그리기만 하고 값 읽기·바꾸기·동작은 SettingsScript의 함수(명령어: setEnabled·setOption·reset·runAction, 공통 설정: setCommonOption·resetCommon·runCommonAction, resetAll)를 호출한다
│  │  └─ ui/
│  │     ├─ picker/     # 후보 피커: 커서 아래 목록(inline)·검색창과 그리드(full). 후보는 { item, name, label, chip, hit }, 이미지는 glyph(이모지)·picture(그 밖의 이미지) 콜백으로 받는다
│  │     ├─ flag-line.js # 옵션 바: 목록과 상태 표시줄 사이에 명령어 옵션(플래그)을 칩으로 (내용은 command-line.js의 flagLine)
│  │     ├─ picture.js  # 후보 이미지: 후보의 picture 키로 명령어의 picture(key)에서 이미지(Blob)를 받아 동그란 canvas로 (받기 전에는 twemoji)
│  │     └─ twemoji.js  # 이모지 → 인라인 SVG (twemoji). CSP 때문에 <img>를 쓰지 않는다
│  ├─ platform/         # log·dom(deepActiveElement·isTypingTarget)·ime-keys·http·local-cache·debug-gate·storage
│  ├─ site/             # 아카라이브에 대한 지식. 사이트가 바뀌면 여기를 고친다
│  │  ├─ page.js        # 페이지 종류 판별
│  │  ├─ theme.js       # 사이트 어두운 테마 판별 (isDarkPage), 섀도 호스트 속성(HOST_ATTRIBUTE = 공개 프로토콜 data-arca-command), 열린 화면 테마 따라가기 (followSiteTheme)
│  │  ├─ fields.js      # 명령어를 바로 실행하는 입력 필드의 선택자 (본문 RICH_EDITOR, 댓글창 COMMENT_BOX)
│  │  ├─ editor.js      # 글쓰기 에디터(Froala): getEditor, 커서 위치에 HTML 넣기(insertHtml), 엔진이 본문에 넣을 때 선택 영역 바꾸기(replaceSelectionHtml → insertRich), 실행 취소 단계(saveUndo)
│  │  └─ upload.js      # 글쓰기 에디터 설정대로 이미지 업로드 (uploadAll → 장마다 { link }). 올린 주소는 조회 키가 30분쯤 뒤 만료되므로 글 밖에 저장하지 않는다
│  └─ ui/toast.js       # 화면 아래 잠깐 뜨는 토스트 (showToast(문자열, 시간), 시간 0이면 진행 상황처럼 계속 둔다). 다른 스크립트는 client.toast로 호출한다
packages/test-client/   # 테스트 클라이언트. 기능 쪽 스크립트와 같은 구조(main·client·commands·common·library)
packages/*/test/        # 유닛 테스트. src/와 같은 폴더 구조
tools/                  # 테스트 도구. scripts.mjs: 테스트하는 스크립트 목록, test/gm.js: 유닛 테스트의 가짜 GM API
.github/workflows/      # 배포. release.yml: 아카커맨드 Release, publish-client.yml: arca-command-client npm
```

## 폴더 사이 import 규칙 상세

```
아카커맨드:      platform·arca-command-client/protocol·theme ← command
                platform ← site ← ui ← host ← main          (host는 command도 쓴다)
```

- 오른쪽은 왼쪽을 가져다 쓸 수 있고, 반대로는 쓰지 않는다.
- **다른 스크립트(기능 쪽)는 아카커맨드를 import하지 않는다**(다른 저장소다). 명령어 등록(설정 포함)·공통 설정 읽기(`client.common`), 페이지 종류(`client.page`, `PAGE`)·테마(`client.isDark()`)·섀도 호스트 속성(`client.hostAttribute`)·토스트(`client.toast`)·이미지 업로드(`client.upload`)·본문 넣기(`client.insertHtml`)·실행 취소 단계(`client.saveUndo`)·설정 화면 열기(`client.openSettings`)는 모두 `client.js`의 `client`로 쓴다.
- 기능에 아카라이브 지식(선택자·에디터 등)이 새로 필요하면 기능에 넣지 말고 아카커맨드의 `site/`에 두고 `host.js`의 `services`와 `arca-command-client`에 기능을 더한다(프로토콜을 넓힐 때는 아래 "스크립트 사이 프로토콜"을 따른다).
- `arca-command-client`는 자기 패키지 밖을 import하지 않는다(`platform/`도 쓰지 않는다). 서드파티가 이것만 받아 쓸 수 있어야 한다.
- `command/`는 `platform/`과 `arca-command-client/protocol`·`arca-command-client/theme` 말고는 import하지 않는다. 사이트에 맞출 것(입력 필드 선택자·테마·호스트 속성)과 다른 스크립트에 줄 것(info·services)은 `host.js`가 `startCommands`로 넘긴다. 엔진에 사이트·멤버 지식이 필요해지면 엔진에 넣지 말고 설정이나 콜백(예: 명령어의 `picture`)으로 받게 한다.
- 엔진이 본문(rich 칸)에 HTML을 넣을 때(명령어·입력 변환의 `write.html`)는 `startCommands`의 `insertRich`(아카커맨드는 `site/editor.js`의 `replaceSelectionHtml`, 글쓰기 에디터로)를 먼저 쓰고, 처리하지 않으면 `execCommand('insertHTML')`로 넣는다. Chrome의 `insertHTML`은 넣은 요소에 인라인 스타일(`font-family: inherit` 등)을 덧붙이고, 글쓰기 에디터는 Ctrl+Z를 자기 실행 취소 단계로 처리하기 때문이다. 본문의 글자 `write`도 HTML로 바꿔 같은 길로 넣는다. 명령어 결과는 `removeFirst`로 명령어 글자를 먼저 지운 상태도 실행 취소 단계로 남긴다.
- `command/` 밖에서는 `command/index.js`만 import한다(엔진 안쪽 파일을 직접 쓰지 않는다). 필요한 것이 없으면 `index.js`에서 내보낸다.
- 새 파일은 **그 파일이 가져다 쓰는 것 중 가장 오른쪽 폴더와 같거나 더 오른쪽**에 둔다. 예: 아카라이브 선택자를 알면 `platform`이 아니라 `site`.
- 같은 파일 안에 왼쪽 폴더에 둘 부분과 오른쪽 폴더에 둘 부분이 섞이면 나눈다(예: 엔진의 `ui/twemoji.js`는 사이트를 모르는 그리기만 맡는다).
- `arca-command-client`를 바꾸면 그것을 쓰는 다른 저장소가 새 버전을 받아야 반영된다. npm으로 배포하고, 다른 저장소는 npm의 버전을 받는다.

## 설정 화면과 명령어 설정

설정 항목은 명령어다. 명령어가 자기 설정(`defaultEnabled`·`options`·`actions`)을 들고 등록하고(명령어 쪽 스펙은 [command-spec.md](command-spec.md)의 "명령어의 설정"), 스크립트 전체에 걸리는 것은 `createClient`의 `common`(공통 설정)으로 넘긴다. 따로 등록하는 설정 탭은 없다.

- 설정 화면(`command/settings/`)의 스크립트 하나(`SettingsScript`)는 `bridge.js`가 그 스크립트의 명령어(등록한 순서)와 `hello`로 받은 공통 설정으로 만든다. 쓸 수 있는 곳의 이름·풀이는 엔진(`settings/panel.js`의 `PLACES`)에 고정돼 있고 스크립트가 바꿀 수 없다. 명령어 항목(`SettingsItem`)은 **등록 키 `k`**로 가리키고 이름은 명령어의 `title`(없으면 `/<name>`)로 보인다(`SettingsItem`의 `name`, 명령어는 `command`). 명령어·공통 설정·라이브러리 중 하나라도 있으면 설정 화면에 보인다.
- 새 종류의 입력(숫자 등)이 필요하면 `command/settings/index.js`의 `SettingOption`, `command/settings/panel.js`의 `renderOption`, `bridge.js`의 모양 확인(`optionsOf`), `arca-command-client`의 값 검사(`store.js`의 `isValid`)를 함께 고친다.
- 설정 화면은 값을 직접 저장하지 않는다. GM 저장소가 스크립트마다 따로라서, 값은 `arca-command-client`가 그 스크립트의 저장소에 저장한다(`createClient`의 `storage`). 화면이 값을 바꾸면 `bridge.js`가 클라이언트에 `call`(명령어: `setting.enable`·`setting.option`·`setting.reset`·`setting.action`을 `k`로, 공통 설정: `common.option`·`common.reset`·`common.action`, 스크립트 전체: `script.reset`)로 묻고, 응답의 새 값(`state`)을 둔다. 명령어용과 공통 설정용 호출을 섞지 않는다.
- 꺼진 명령어는 등록한 채로 둔다. `bridge.js`가 켜짐이 바뀐 것을 받으면 레지스트리에 알려(`refresh`) 입력 필드 명령어 목록·팔레트에서 뺀다(`CommandDef.enabled()`).
- 다른 탭에서 바꾼 값은 따라가지 않는다(화면 밖 변경을 알리는 메시지가 없다).
- 설정 화면은 헤더의 `명령어 | 라이브러리 | 정보`로 뷰를 나눈다(라이브러리를 주고받는 스크립트가 없으면 라이브러리를, 명령어 스크립트가 없으면 명령어를 뺀다. 정보는 늘 있어 등록한 스크립트가 없어도 열린다).
  - 명령어 뷰: 위에 스크립트 선택 줄(`스크립트 [드롭다운]  명령어 n개`), 왼쪽 목록 맨 위에 `공통 설정` 하나, 그 아래 제목 없이 구분선으로 나눠 명령어(`items`, 등록한 순서). 명령어 상세에는 `사용` 스위치·설명·쓸 수 있는 곳·동작·세부 설정을 보인다. 엔진 자체 명령어(`/settings`)는 목록에 넣지 않는다.
  - 라이브러리 뷰: `없는 라이브러리`, 라이브러리 스크립트, 라이브러리를 주고받는 명령어 스크립트. 라이브러리 스크립트(명령어·공통 설정 없이 라이브러리만 주고받는 스크립트)는 명령어 뷰의 드롭다운에 두지 않는다.
  - 정보 뷰: 왼쪽 목록 맨 위에 엔진 자신(`startCommands`의 `about`: 이름·버전·빌드·링크·새 버전 확인), 구분선 아래 `로드된 스크립트`(bridge가 `setConnections`로 알린다). 메시지 프로토콜 버전이 달라 연결하지 않은 스크립트도 여기에만 보인다. 화면에는 `⚠ 호환성`으로 안내하고 상세에는 `메시지 프로토콜 버전`이라고 쓴다('규약'이라는 말을 화면에 쓰지 않는다).
- 공통 설정은 `createClient`의 `common`으로 명령어와 **따로** 받는다(`hello`의 `settings`). 섹션(`CommonSection`: `id`·`title`·`description`·`options`·`actions`)을 스크립트마다 `공통 설정` 하나에 모아 보이고, `사용` 스위치는 없다. 값은 섹션 id로 주고받고(`read()`의 `common`), 클라이언트는 `common:<섹션 id>` 키로 저장한다. 명령어가 어느 섹션을 쓰는지는 설정 화면에 보이지 않는다.
- 페이지 종류(`PAGE`, 판별은 `site/page.js`): `list`(글 목록), `article`(글 보기), `write`(글쓰기), `edit`(글 수정), `other`(그 밖). 주소 형태로만 판별한다.

## 스크립트 사이 프로토콜 (`arca-command-client/protocol`)

- window의 CustomEvent(`arca-command:host`·`arca-command:client`)로 주고받고, `detail`에는 **JSON 문자열만** 싣는다(Firefox는 다른 샌드박스가 만든 객체를 읽지 못한다). 파일은 base64(`toWire`·`fromWire`)로 싣는다.
- 핸드셰이크: 먼저 호환 층(아래 절)의 `announce`로 서로 누구이고 프로토콜 버전이 맞는지 알아낸다. 버전이 같은 아카커맨드를 만난 클라이언트가 `hello`를 보내고, 아카커맨드는 그 클라이언트에게 `ready`(`to`)로 답한다. 클라이언트는 `announce`로 알아본 호스트의 `ready`만 받는다. 새 호스트(`h`가 바뀜, HMR 포함)를 만나면 살아 있는 등록을 모두 다시 보낸다. `ready`에는 `info`(page·dark·hostAttribute·services)가 실린다.
- 메시지 모양을 하위 호환되지 않게 바꾸면 `PROTOCOL`을 올린다. 메시지 종류·필드를 더하는 것은 하위 호환으로 한다(모르는 메시지는 무시된다). 이 규칙은 데이터 층에만 해당하고, 호환 층은 바꾸지 않는다.
  - `PROTOCOL`이 다르면 연결하지 않고 양쪽이 안내한다: 아카커맨드는 `onMismatch`(토스트)와 정보 뷰, 클라이언트는 `status: 'mismatch'`(`setupClientMenu`의 메뉴·`setupClientNotice`의 배너). 판정은 호환 층의 `announce`로만 한다.
  - 하위 호환으로 더한 호스트 서비스는 `ready`의 `services`(이름 목록)에 넣어 지원 여부를 알린다. 클라이언트는 목록에 없는 서비스를 보내지 않고(`call`은 거절하고 처음 한 번 알림, `fire`는 버림), 서비스는 `client.supports(이름)`로 미리 볼 수 있다. `services`가 없는 옛 아카커맨드는 모두 있는 것으로 본다. 호스트 서비스가 아닌 기능도 같은 목록으로 알린다(라이브러리 `provide`, 입력 변환 `transform`, 입력 변환의 `block` 문맥·`exit` 결과 `transformExit`, 입력 변환의 지우기(`deletes`·`inputType`·`inline` 문맥·`unwrap` 결과) `transformUnwrap`).
- 호스트 서비스를 더할 때는 아카커맨드 `host.js`의 `services`와 `packages/arca-command-client/src/index.js`의 클라이언트 메서드를 함께 더한다(이름이 같아야 `supports`가 맞는다). 응답이 필요 없는 단방향 메시지는 아카커맨드가 없을 때 버린다(`fire`).
- 클라이언트 스크립트는 Tampermonkey 메뉴를 직접 달지 않고 `setupClientMenu(client, { register: GM_registerMenuCommand, unregister: GM_unregisterMenuCommand, signal })`를 쓴다.
- 아카커맨드가 없거나 프로토콜 버전이 맞지 않을 때의 화면 안내는 `setupClientNotice(client, { never, signal, installUrl? })`로 띄운다(`never`: 다시 보지 않기 값을 스크립트의 GM 저장소에). 배너는 페이지에 하나만 두고 스크립트끼리 배너의 `data-entries` 속성과 `arca-command:notice` 이벤트로 주고받는다(모양은 호환 층). 아카커맨드가 없으면 모든 스크립트가 기다리므로 스크립트 이름 없이 아카커맨드 설치 카드 하나로, 버전이 맞지 않거나 이어지지 못한 스크립트가 있으면 스크립트마다 한 줄인 목록 카드로 그린다. 목록 카드가 떴다면 아카커맨드는 있는 것이므로 `missing` 줄도 "아카커맨드와 연결하지 못함"과 [다시 연결]로 그린다. [다시 연결]은 `{ t: 'retry' }`를 보내고, 기다리는 스크립트는 `client.reconnect()`(앞서 hello를 보낸 아카커맨드에도 announce부터 다시)로 다시 찾는다. 같은 프로토콜의 아카커맨드에 hello를 보냈는데 `ready`가 없으면 `client.connecting`이 참이다. [설치하기]가 여는 주소(`installUrl`)는 기본이 `ARCA_COMMAND_INSTALL_URL`(최신 Release의 `ArcaCommand.user.js`)이다. `userscript.meta.js`의 `RELEASE`와 같은 주소이므로 바꾸면 함께 고친다.
- 페이지 스크립트도 같은 이벤트를 보낼 수 있다. 서드파티 등록을 받는 것이 목적이라 막지 않으므로, 메시지로 받는 값은 믿지 말고 모양을 확인해 쓴다.

### 호환 층 (`arca-command:compat`)

스크립트 사이 메시지를 두 층으로 나눈다.

| 층 | 이벤트 | 하는 일 | 바꾸는 규칙 |
| --- | --- | --- | --- |
| 호환 층 | `arca-command:compat`, `arca-command:notice` | 서로가 누구이고 어느 프로토콜 버전인지 알린다. 안내 배너를 맞춘다 | **고정**. 버전이 없고 필드를 더하기만 한다 |
| 데이터 층 | `arca-command:host`·`arca-command:client` | 등록·호출·설정·라이브러리 | `PROTOCOL`을 올려 바꿀 수 있다 |

- **왜 나누나**: 버전이 맞지 않는다는 사실은 버전이 맞지 않는 상대에게도 전해져야 한다. 지금은 그 정보(`p`)가 바뀔 수 있는 `ready`·`hello` 안에 있어서, 이 두 메시지의 모양을 바꾸면 옛 클라이언트는 상대를 알아보지 못하고 "아카커맨드 없음"으로 잘못 안내한다. 판정에 필요한 것만 고정된 층으로 빼 두면 데이터 층은 `PROTOCOL`을 올려 마음대로 바꿀 수 있다.
- **협상은 하지 않는다**: 양쪽이 아는 버전 가운데 높은 것을 고르는 식으로 여러 버전을 함께 돌리지 않는다. 호환 층은 **알아내고 안내하는 데까지만** 맡는다. 같은 `PROTOCOL` 안에서 더한 기능은 지금처럼 `ready`의 `services`로 알린다.
- **코드 위치**: 상수와 모양 검사는 `packages/arca-command-client/src/compat.js`에 따로 두고, `arca-command-client/protocol`이 다시 내보낸다. 그래서 아카커맨드의 bare import 규칙은 바뀌지 않는다. 이 파일은 고정 층이라는 것을 머리 주석에 적는다.

#### 고정 규칙

- 이벤트 이름(`arca-command:compat`·`arca-command:notice`), `detail`이 JSON 문자열이라는 것, 아래 필드의 이름·뜻은 **바꾸지도 빼지도 않는다**. 필드나 `t`를 더하는 것만 허용하고, 모르는 필드·`t`는 무시한다.
- 호환 층에는 버전 번호가 없다. 꼭 바꿔야 할 일이 생기면 이벤트 이름을 새로 만든다(옛 이벤트도 함께 보낸다).
- 받은 값은 믿지 않는다. 문자열은 길이를 잘라 화면에 쓰고, 숫자가 아닌 `p`는 버린다.

#### 메시지 (`arca-command:compat`)

- `announce { role, id, name, version, p, client?, ask?, to? }`
  - `role`: `'host'`(아카커맨드) | `'client'`
  - `id`: 데이터 층의 `h`·`c`와 같은 값 (HMR로 새로 뜨면 바뀐다)
  - `name`·`version`: 스크립트 이름·버전 (정보 뷰와 안내에 쓴다)
  - `p`: 데이터 층 프로토콜 버전(`PROTOCOL`). **하나만** 싣는다
  - `client`: `arca-command-client` 패키지 버전 (클라이언트만, 배너 주인을 고를 때 쓴다)
  - `ask`: `true`면 받은 쪽의 반대 역할이 `announce`(`ask` 없이)로 답한다. 답에는 `to: id`를 달고, `to`가 다른 쪽은 무시한다
- 흐름:
  1. 아카커맨드와 클라이언트는 뜰 때 `announce { ask: true }`를 보낸다. 어느 쪽이 먼저 떠도, 늦게 뜬 쪽의 `ask`에 먼저 뜬 쪽이 답하므로 맞물린다.
  2. `p`가 같으면 데이터 층을 연다. 클라이언트는 `hello`를 보내고 지금처럼 `ready`를 받는다.
  3. `p`가 다르면 데이터 층을 열지 않는다. 아카커맨드는 `onMismatch`와 정보 뷰(`setConnections`, `announce`의 `id`로 두고 같은 `name`이 다시 뜨면 앞의 것을 지운다)에, 클라이언트는 `status: 'mismatch'`(`client.mismatch`: `{ host, client, name, version }`, `host`는 아카커맨드의 `p`)에 알린다. 이때 어느 쪽을 업데이트할지는 `p`가 낮은 쪽으로 정한다.
  4. 정리될 때는 데이터 층의 `bye`를 그대로 쓴다. 연결하지 않은 상대가 사라진 것은 알 필요가 없다(다음 페이지에서 다시 알린다).

#### 안내 배너 (`arca-command:notice`)

- 배너 호스트 속성(`data-arca-command-notice`)·`data-entries`·버튼 이벤트(`{ t: 'never' | 'close' | 'retry' }`, 모르는 `t`는 무시)를 호환 층으로 보고 고정한다.
- `data-entries`의 줄: `{ [스크립트 이름]: { kind, update?, client } }`
  - `kind`: `'missing'` | `'mismatch'` | `'unreachable'`(아카커맨드가 announce로 답했는데 이어지지 못함). `mismatch`가 아닌 줄(모르는 `kind` 포함)은 목록 카드에 "아카커맨드와 연결하지 못함"과 [다시 연결]로 그린다(모두 `missing`일 때만 아카커맨드 설치 카드)
  - `client`: 그 줄을 넣은 스크립트의 `arca-command-client` 패키지 버전
- **배너 주인**: 배너 호스트의 `data-client`에 배너를 그린 스크립트의 패키지 버전을 단다. 그보다 판이 높은 스크립트가 줄을 넣으면 줄을 그대로 옮겨 자기 코드로 배너를 다시 만든다(같거나 낮으면 줄만 더한다). 그래서 줄을 넣은 스크립트 가운데 가장 새 판의 모양·문구로 보인다. `data-client`가 없거나 모양이 틀리면 가장 낮은 판으로 본다.
- 라이브러리 안내는 지금처럼 아카커맨드가 그린다(`command/library-notice.js`). 이 배너에는 싣지 않는다.

#### 들이는 방법

- 호환 층을 쓰는 클라이언트가 아직 배포되지 않았으므로 옛 판을 챙기지 않는다. `PROTOCOL`은 1로 두고, 버전 판정은 호환 층의 `announce`로만 한다. 데이터 층의 `ready`·`hello`에는 `p`를 싣지 않는다. 호환 층 이전의 아카커맨드·클라이언트와는 서로 알아보지 못한다(아카커맨드 없음으로 보인다).
- `data-entries`의 줄에는 늘 `client`가 있다고 보고, 없는 줄은 모양이 틀린 것으로 버린다.
- 패키지 버전(`client`)은 `arca-command-client`의 `package.json`에서 가져온다(`import { version } from '../package.json'`, Vite의 JSON named import). 그래서 이 패키지는 Vite로 묶어 쓴다.

### 라이브러리 (스크립트끼리 주고받는 서비스)

- 클라이언트끼리 바로 이벤트를 주고받지 않는다. 제공(`provide`)·구독(`use`)·호출(`invoke`)은 늘 아카커맨드(`command/bridge.js`)를 거치고, 아카커맨드가 제공 쪽에 `call`(`m: 'provide'`)로 넘겨 응답(`reply`)을 돌려준다. 핸드셰이크·지연 로드·사라짐·HMR 재등록·버전·안내는 아카커맨드와 `arca-command-client`가 맡고 기능 쪽 스크립트는 신경 쓰지 않는다.
- 서비스 이름은 `<스크립트 id>/<서비스>`다. 아카커맨드는 앞부분이 그 클라이언트의 `hello`의 `info.id`와 같고, 그 이름을 먼저 등록한 클라이언트가 살아 있지 않을 때만 받는다(못 받으면 `unprovided`). 사칭은 이것으로 다 막을 수 없으므로 제공 쪽은 받은 인자·`from`을 믿지 않는다.
- 버전 비교는 `protocol.js`의 `satisfies`(caret 규칙) 한 곳에서 하고, 판정은 아카커맨드가 해서 `service` 메시지의 상태(`ready`·`missing`·`version`)로 알린다. 클라이언트는 `waiting`(연결 전)·`unsupported`(옛 아카커맨드)를 더한다.
- 라이브러리 기능은 `ready`의 `services`에 든 `'provide'`(`LIBRARY_SERVICE`)가 있는지로 지원 여부를 판단한다. 없으면 클라이언트는 라이브러리 메시지를 보내지 않고 `provide`는 처음 한 번 알리며, `use`는 `unsupported`가 된다.
- 꼭 필요한 라이브러리는 `createClient`의 `info.requires`(서비스 단위: `service`·`version`·`name`·`installUrl`)에 적는다. 없거나 버전이 맞지 않으면 **아카커맨드가** 안내 카드(`command/library-notice.js`, 스크립트마다 한 줄·줄 안에 라이브러리마다 할 일)와 설정 화면(라이브러리 뷰의 `없는 라이브러리`, 스크립트 드롭다운·뷰 전환의 ⚠, 명령어 목록 아래 ⚠ 줄)에 알린다. `setupClientNotice`의 배너는 스크립트마다 패키지 버전이 달라 같은 배너를 다르게 그릴 수 있으므로 라이브러리 안내를 싣지 않는다(옛 아카커맨드라 라이브러리를 못 쓸 때의 `mismatch` 줄만). 두 목록 카드가 같은 모양이 되게 카드 CSS·아이콘은 `arca-command-client/theme`의 `NOTICE_CSS`·`NOTICE_ICONS` 한 곳에 둔다.
- 설정을 등록하지 않은 스크립트도 라이브러리를 제공하거나 필요로 하면 아카커맨드가 그 스크립트를 라이브러리 뷰에 보인다(라이브러리 스크립트).
