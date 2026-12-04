# 아카커맨드 (ArcaCommand)

아카라이브(`https://arca.live/b/*`)에서 `/` 명령어를 쓰게 하는 유저스크립트 엔진이다. 글쓰기 본문·댓글창에서 `/`로 시작하는 명령어를 치면 그 자리에서 바로 동작하고, 입력 필드가 아닌 곳에서 `/`를 치면 화면 가운데에 명령어 팔레트가 뜬다. 기능마다 켜고 끄는 설정 화면은 Tampermonkey 메뉴의 `설정`이나 `/settings`로 연다.

아카커맨드 혼자서는 `/settings`만 있다. 명령어는 아카커맨드에 이어지는 다른 유저스크립트가 `arca-command-client`로 더한다(예: `/e`·`/cut` 같은 명령어를 가진 스크립트). 새 스크립트는 `pnpm create arca-command my-script`(또는 `npm create arca-command@latest my-script`)로 만든다.

## 설치

Tampermonkey 등 유저스크립트 관리자에서 아래 주소를 연다. 업데이트는 관리자가 알아서 받는다.

<https://github.com/ArcaCommand/arca-command-core/releases/latest/download/ArcaCommand.user.js>

## 프로젝트 구성

pnpm workspace다. 구현 규칙은 [AGENTS.md](AGENTS.md)에 있다.

| 경로 | 역할 |
| --- | --- |
| `packages/arca-command-core/` | 아카커맨드: 명령어 엔진(`src/command/`), 아카라이브 지식(`src/site/`), 토스트(`src/ui/`), 진입점(`src/main.js`·`src/host.js`). 헤더는 `userscript.meta.js`, 빌드 설정은 `vite.config.js` |
| `packages/arca-command-client/` | `arca-command-client`: 다른 스크립트(서드파티 포함)가 아카커맨드에 명령어·설정 탭을 등록하고 페이지 종류·테마·이미지 업로드 등을 받는 길, 스크립트끼리 라이브러리를 주고받는 길(`provide`·`use`, 아카커맨드가 중개). 메시지 프로토콜(`protocol.js`), 공용 화면 색(`theme.js`). 이 패키지 밖을 import하지 않는다 |
| `packages/create-arca-command/` | `create-arca-command`: 아카커맨드에 명령어를 더하는 유저스크립트 프로젝트 만들기(`pnpm create arca-command`). 템플릿은 `templates/`, 패키지 매니저(pnpm·npm·yarn·bun)는 만드는 사람이 고른다 |
| `tools/browser/` | 실제 페이지에서 확인하는 테스트 브라우저 도구 (전용 Chrome·Firefox 프로필, puppeteer-core) |
| `tools/dev-test.mjs` | 자동화 테스트용 개발 서버(`pnpm dev:test`) 띄우기·내리기 |
| `packages/test-client/` | 테스트 클라이언트(배포하지 않음): 아카커맨드의 기능을 모두 쓰는 테스트 스크립트 A와, 여러 스크립트가 함께 이어지는 것과 A의 라이브러리를 쓰는 것을 보는 B |
| `tools/scripts.mjs` | 테스트하는 스크립트 목록 |
| `.github/workflows/release.yml` | `main`에서 버전이 올라가면 GitHub Release로 배포 |

디버그 빌드는 로드 시 콘솔에 `[ArcaCommand] <버전> 로드됨`처럼 이름과 버전을 출력한다. 배포 빌드에는 이 코드가 없다.

## 빌드

```bash
pnpm install
pnpm dev          # 개발 서버 (3200, 디버그 빌드)
pnpm build        # 배포 빌드 → packages/arca-command-core/dist/ArcaCommand.user.js · ArcaCommand.meta.js
pnpm build:debug  # 디버그 빌드 → packages/arca-command-core/dist/ArcaCommand.debug.user.js
```

패키지 관리자는 pnpm이다(`npm install`은 쓰지 않는다). 개발 서버로 설치하려면 Tampermonkey에서 `http://localhost:3200/__vite-plugin-monkey.install.user.js`를 연다.

## 배포

`packages/arca-command-core/package.json`의 버전을 올려 `main`에 올리면 GitHub Actions가 빌드해 Release `v<버전>`을 만든다(`ArcaCommand.user.js`·`ArcaCommand.meta.js`·`LICENSE`). 그 버전의 Release가 이미 있으면 아무것도 하지 않는다.

`packages/arca-command-client/package.json`의 버전을 올려 `main`에 올리면 GitHub Actions(`publish-client.yml`)가 [npm](https://www.npmjs.com/package/arca-command-client)에 배포한다(Trusted Publisher, 토큰 없음). npm에 그 버전이 이미 있으면 아무것도 하지 않고, `-`가 들어간 버전은 `next` 태그로 올린다.

`packages/create-arca-command/package.json`의 버전도 같은 방식으로 `publish-create.yml`이 [npm](https://www.npmjs.com/package/create-arca-command)에 배포한다. 템플릿이 받는 `arca-command-client` 버전(`src/generate.js`의 `VERSIONS`)은 `packages/arca-command-client`의 버전과 같아야 한다(`pnpm test`가 확인한다).

## 브라우저 테스트

Tampermonkey를 설치해 둔 전용 프로필의 Chrome·Firefox로 확인한다. 대부분은 로컬 하네스 페이지(디버그 빌드만 주입됨)에서 돌고, 사이트가 바뀌면 깨지는 것만 실제 아카라이브 페이지(smoke)에서 본다. 프로필은 저장소 밖 `~/.browser-test-profiles/arca-command-core/`에 있는 이 저장소 전용이다(다른 저장소와 함께 쓰지 않는다). 테스트하는 채널은 도구가 아카라이브 메인 페이지에서 가장 처음 보이는 채널로 정한다.

```bash
pnpm dev:test                    # 테스트용 개발 서버 (3201부터 빈 포트, 백그라운드로 띄워 둔다)
pnpm browser:chrome start        # 테스트 Chrome 띄우기 (Firefox는 browser:firefox)
pnpm browser:install             # 테스트 서버의 스크립트를 Tampermonkey에 설치 (--firefox, --only=<id>)
pnpm browser:check               # 채널을 열어 스크립트 로그·오류 출력
pnpm browser:ui                  # 하네스 페이지에서 화면(팔레트·피커·설정 화면·토스트)의 레이아웃·테마·키 격리 (browser:test ui와 같다)
pnpm browser:test                # 실제 아카라이브 smoke (ui | basic | scenarios | library | harness | all)
pnpm browser:stop                # 테스트 브라우저 닫기
```

아카커맨드는 이 저장소의 테스트 클라이언트만으로 테스트한다. 다른 저장소의 스크립트도 함께 띄워 보려면 커밋하지 않는 `tools/siblings.local.json`에 적는다. 적은 것만 `dev:test`가 함께 띄운다. 예:

```json
{
  "<스크립트 id>": { "dir": "../<그 저장소>/packages/<패키지>", "name": "<이름>", "log": "[<로그 접두어>]" }
}
```

테스트 중에는 사이트에 글·댓글·추천 등을 남기는 요청이 막힌다. 테스트 규칙은 [AGENTS.md](AGENTS.md)와 [docs/testing-and-release.md](docs/testing-and-release.md)를 본다.

## 라이선스

MIT
