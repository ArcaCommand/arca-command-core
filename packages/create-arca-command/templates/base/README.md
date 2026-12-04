# {{displayName}}

{{description}}

아카라이브(`https://arca.live/b/*`)의 `/` 명령어 엔진 [아카커맨드](https://github.com/ArcaCommand/arca-command-core)에 명령어를 더하는 유저스크립트다. 아카커맨드와는 [`arca-command-client`](https://www.npmjs.com/package/arca-command-client)의 메시지로만 이야기하므로, 사용자의 브라우저에 아카커맨드가 설치되어 있어야 동작한다.

{{#repo}}
## 설치

Tampermonkey 등 유저스크립트 관리자에서 아래 주소를 연다{{#release}}(GitHub Release가 만들어진 뒤){{/release}}.

<{{repo}}/releases/latest/download/{{scriptName}}.user.js>

{{/repo}}
## 개발

```sh
{{pmInstall}}
{{pmRun}} dev          # 개발 서버 ({{port}}, 디버그 빌드)
{{pmRun}} build        # 배포 빌드 → dist/{{scriptName}}.user.js · {{scriptName}}.meta.js
{{pmRun}} build:debug  # 디버그 빌드 → dist/{{scriptName}}.debug.user.js
{{pmRun}} test         # 유닛 테스트 (Vitest)
```

개발 서버를 켠 채 Tampermonkey에서 `http://localhost:{{port}}/__vite-plugin-monkey.install.user.js`를 열어 설치하면, 코드를 고칠 때마다 페이지를 새로 고치지 않고 명령어가 다시 등록된다(HMR). 아카커맨드도 함께 설치해 두어야 한다.

| 경로 | 역할 |
| --- | --- |
| `src/main.js` | 진입점: Tampermonkey 메뉴·안내 배너, 명령어 등록, HMR 정리 |
| `src/client.js` | 아카커맨드 클라이언트(`createClient`). 스크립트 id·이름, 설정 저장소, 공통 설정 |
| `src/commands/` | 명령어. 파일 하나가 `registerCommand`로 명령어 하나를 등록한다 |
| `src/platform/` | 로그(`log.js`)·GM 저장소(`storage.js`)·디버그 게이트(`debug-gate.js`) |
| `userscript.meta.js` | 유저스크립트 헤더(이름·설명·`connect` 등) |
| `vite.config.js` | 빌드 설정 (vite-plugin-monkey) |

- 명령어 스펙(`CommandDef`)과 클라이언트 기능은 `arca-command-client`의 README와 JSDoc에 있다.
- `GM_*`는 전역이 아니라 `import { GM_getValue } from '$'`로 가져온다. `@grant`는 빌드가 쓴 것을 찾아 넣는다.
- 디버그 전용 코드는 `if (__DEBUG_BUILD__)`로 감싸면 배포 빌드에서 빠진다.
- 사이트 위에 띄우는 화면은 Shadow DOM 안에 만들고 `THEME_CSS`, `client.hostAttribute`, `stopKeyLeaks`를 쓴다{{#ui}} (`src/commands/hellobox.js`){{/ui}}.
{{#pnpm}}
- pnpm은 공개된 지 하루가 지나지 않은 버전을 설치하지 않는다. `arca-command-client`의 새 버전은 바로 받도록 `pnpm-workspace.yaml`의 `minimumReleaseAgeExclude`에 적어 두었다.
{{/pnpm}}
{{#npm}}
- npm에 `min-release-age`를 설정해 두었어도 `arca-command-client`의 새 버전은 바로 받도록 `.npmrc`의 `min-release-age-exclude`에 적어 두었다.
{{/npm}}
{{#yarn}}
- Yarn이 공개된 지 오래되지 않은 버전을 막아도 `arca-command-client`의 새 버전은 바로 받도록 `.yarnrc.yml`의 `npmPreapprovedPackages`에 적어 두었다.
{{/yarn}}
{{#bun}}
- Bun에 `minimumReleaseAge`를 설정해 두었어도 `arca-command-client`의 새 버전은 바로 받도록 `bunfig.toml`의 `minimumReleaseAgeExcludes`에 적어 두었다.
{{/bun}}
{{#release}}

## 배포

`package.json`의 `version`을 올려 `main`에 올리면 GitHub Actions(`.github/workflows/release.yml`)가 빌드해 Release `v<버전>`을 만든다(`{{scriptName}}.user.js`·`{{scriptName}}.meta.js`·`LICENSE`). 그 버전의 Release가 이미 있으면 아무것도 하지 않는다. lockfile을 함께 커밋해 두어야 한다.
{{/release}}

## 라이선스

MIT
