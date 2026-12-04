# create-arca-command

[아카커맨드](https://github.com/ArcaCommand/arca-command-core)(아카라이브 `/` 명령어 엔진 유저스크립트)에 명령어를 더하는 유저스크립트 프로젝트를 만든다.
만들어진 프로젝트는 [`arca-command-client`](https://www.npmjs.com/package/arca-command-client)로 아카커맨드에 명령어를 등록하고, Vite + [vite-plugin-monkey](https://github.com/lisonge/vite-plugin-monkey)로 빌드한다.

```sh
pnpm create arca-command my-script
npm create arca-command@latest my-script
yarn create arca-command my-script
bun create arca-command my-script
```

폴더·스크립트 id·이름·설명·작성자·GitHub 저장소·개발 서버 포트·패키지 매니저·예제를 차례로 묻는다. Enter를 누르면 괄호 안의 기본값을 쓴다.
패키지 매니저의 기본값은 create를 실행한 매니저다.

## 만들어지는 것

| 경로 | 내용 |
| --- | --- |
| `src/main.js` | 진입점: Tampermonkey 메뉴·안내 배너(아카커맨드가 없을 때), 명령어 등록, HMR 정리 |
| `src/client.js` | 아카커맨드 클라이언트(`createClient`): 스크립트 id·이름, GM 저장소, 공통 설정 자리 |
| `src/commands/hello.js` | 예제 명령어 `/hello`: 인사말 넣기, 세부 설정, 팔레트에서 토스트 |
| `src/commands/hellobox.js` | (선택) 화면 예제 `/hellobox`: Shadow DOM 대화상자, `THEME_CSS`·`hostAttribute`·`stopKeyLeaks`·`renderKeyHint` |
| `src/platform/` | 로그·GM 저장소·디버그 게이트 |
| `src/main.test.js`, `vitest.config.js`, `tools/test/gm-mock.js` | 유닛 테스트 (Vitest, 가짜 GM API) |
| `userscript.meta.js`, `vite.config.js` | 유저스크립트 헤더·빌드 설정 (저장소 주소가 있으면 GitHub Releases 업데이트 주소) |
| `.github/workflows/release.yml` | (선택) `package.json` 버전을 올려 `main`에 올리면 GitHub Release로 배포 |
| `pnpm-workspace.yaml` · `.npmrc` · `.yarnrc.yml` · `bunfig.toml` | 고른 매니저의 것 하나: 새 버전 설치 제한(minimum release age)에서 `arca-command-client`를 뺀다 |

## 옵션

주지 않은 것은 묻는다. `--yes`면 묻지 않고 기본값을 쓴다(터미널이 아닐 때도 묻지 않는다).

| 옵션 | 내용 |
| --- | --- |
| `--id <id>` | 스크립트 id (영문 소문자·숫자·`-`, 기본: 폴더 이름) |
| `--name <이름>` | 설정 화면에 보일 이름 (기본: id) |
| `--script-name <이름>` | 유저스크립트 `@name`·빌드 파일 이름 (기본: id를 `MyScript` 모양으로) |
| `--description <설명>` | 유저스크립트 설명 |
| `--author <작성자>` | `@author`·LICENSE (기본: `git config user.name`) |
| `--namespace <값>` | `@namespace` (기본: 작성자, 없으면 id) |
| `--repo <주소>` | GitHub 저장소 (`https://github.com/<owner>/<repo>` 또는 `owner/repo`) |
| `--port <포트>` | 개발 서버 포트 (기본: 3260) |
| `--pm <매니저>` | `pnpm` · `npm` · `yarn` · `bun` |
| `--ui` / `--no-ui` | 화면 예제 `/hellobox` (기본: 넣음) |
| `--release` / `--no-release` | 배포 워크플로 (기본: 저장소 주소가 있으면 넣음) |
| `--install` / `--no-install` | 다 만든 뒤 의존성 설치 (기본: 설치함) |
| `-y`, `--yes` | 묻지 않는다 |

```sh
npm create arca-command@latest my-script -- --pm npm --repo me/my-script --yes
```

이름·설명·작성자에는 생성되는 코드가 깨지지 않게 따옴표(`'` `"` `` ` ``)·`$`·역슬래시·줄바꿈을 쓰지 않는다. 사용자의 브라우저에 아카커맨드가 설치되어 있어야 만든 스크립트가 동작한다.

## 라이선스

MIT
