# arca-command-client

[아카커맨드](https://github.com/ArcaCommand/arca-command-core)(아카라이브 `/` 명령어 엔진 유저스크립트)에 명령어와 설정 탭을 등록하는 클라이언트다.
아카커맨드와는 window의 CustomEvent 메시지로만 이야기하므로, 다른 유저스크립트가 이 패키지만 받아 써도 된다.

```sh
pnpm add arca-command-client
```

```js
import { createClient, setupClientMenu } from 'arca-command-client';
import { GM_registerMenuCommand, GM_unregisterMenuCommand } from '$';

const client = createClient({ id: 'my-script', name: '내 스크립트', version: '1.0.0' });
setupClientMenu(client, { register: GM_registerMenuCommand, unregister: GM_unregisterMenuCommand });

client.registerCommand({
  name: 'hello',
  places: ['body', 'comment'],
  description: '인사 넣기',
  noArgs: true,
  enter: () => ({ write: '안녕하세요' }),
});
```

| 가져오는 곳 | 내용 |
| --- | --- |
| `arca-command-client` | `createClient`·`setupClientMenu`·`setupClientNotice`·`THEME_CSS`·`KEY_HINT_CSS`·`renderKeyHint`·`stopKeyLeaks`·`PAGE`, 명령어·설정 스펙 타입(JSDoc) |
| `arca-command-client/protocol` | 메시지 프로토콜(이벤트 이름·프로토콜 버전 등) |
| `arca-command-client/theme` | 아카커맨드 화면과 같은 색 변수(`THEME_CSS`)·키 안내(`KEY_HINT_CSS`·`renderKeyHint`)·키 격리(`stopKeyLeaks`) |

스펙은 `src/index.js`의 JSDoc에 있다. 사용자의 브라우저에 아카커맨드가 설치되어 있어야 동작한다.

### 화면의 키 안내

자기 화면(대화상자 등)의 안내문을 아카커맨드 팔레트·피커와 같은 키 모양(`<kbd>`)으로 그린다.

```js
import { THEME_CSS, KEY_HINT_CSS, renderKeyHint } from 'arca-command-client';

root.innerHTML = `<style>${THEME_CSS}${KEY_HINT_CSS}${css}</style>… <p class="hint"></p>`;
renderKeyHint(root.querySelector('.hint'), [['Ctrl+Enter', '넣기'], ['Tab·↑↓', '이동'], ['Esc', '닫기']]);
renderKeyHint(el, '↑↓ 고르기 · Enter 실행 · Esc 닫기'); // 글자로 줘도 된다
renderKeyHint(el, hint, { compact: true }); // 좁은 곳: 키 이름 대신 기호(↵ ⇥ ⌫ esc)
```

`Ctrl+Enter`(함께)·`Tab·↑↓`(둘 중 하나)는 키마다 따로 그린다. 명령어의 `usage`나 `suggest`의 `{ hint }`에 같은 키 이름(`Enter`·`Tab`·`Esc`·`Ctrl+Enter`·`↑↓` 등)을 쓰면 아카커맨드의 상태 표시줄에서도 키 모양이 된다.

### 화면의 키 격리

사이트 위에 띄우는 화면은 Shadow DOM 안에 만들고, 호스트에 `client.hostAttribute`와 `stopKeyLeaks`를 건다.
화면 안에서 친 키가 사이트·다른 확장의 단축키에 닿지 않게 window capture에서 끊고, keydown은 `onKeyDown`으로 넘긴다.

```js
import { THEME_CSS, stopKeyLeaks } from 'arca-command-client';

host.setAttribute(client.hostAttribute, 'my-dialog'); // 열려 있는 동안 아카커맨드가 사이트 테마에 맞춰 data-theme을 바꾼다
host.dataset.theme = client.isDark() ? 'dark' : 'light';
const root = host.attachShadow({ mode: 'open' });
root.innerHTML = `<style>${THEME_CSS}${css}</style>…`;
const release = stopKeyLeaks(host, (e) => {
  const target = e.composedPath()[0]; // 누른 곳
  if (e.key === 'Escape') close();
});
// 닫을 때 release()
```

키 이벤트가 안쪽 요소까지 내려가지 않으므로 Shadow DOM 안 요소에 keydown 핸들러를 달지 않고 `onKeyDown`에서 `e.composedPath()[0]`로 구분한다.
글자 입력은 그대로 되지만, 버튼의 Enter·Space는 Firefox가 기본 동작을 하지 않으므로 `onKeyDown`에서 `click()`한다.

### 명령어로 켜 두는 기능

명령어가 끝난 뒤에도 계속 도는 기능(켜기/끄기 상태)을 가진 명령어는, 설정 화면에서 명령어를 끄면 기능도 끈다.
꺼진 명령어는 목록에서 빠져 사용자가 기능을 끌 길이 없어지기 때문이다.

```js
const cmd = client.registerCommand(def, signal);
// 처음 뜰 때: 명령어가 꺼져 있으면 저장해 둔 기능을 되살리지 않는다
if (cmd.enabled && saved.on) startFeature();
// 설정 화면에서 바뀌면(기본값으로 포함) 새 값으로 부른다. 다른 탭에서 바꾼 것은 모른다
cmd.onEnabled((on) => { if (!on) stopFeature(); }, signal);
```

### 입력 변환

친 글자를 그 자리에서 바꾸는 기능(마크다운 입력 모드 등)은 키를 받지 않고 `client.registerTransform(def, signal)`로 등록한다.
아카커맨드가 사용자가 친 글자마다 `transform(ctx)`를 부르고, 돌려준 결과대로 커서 앞 글자를 바꾼다. 문맥·결과의 모양은 `src/index.js`의 `TransformContext`·`TransformResult`에 있다.

```js
client.registerTransform({
  places: ['body'],
  triggers: [' ', '`'],
  transform({ before, lineStart, lineEnd, block }) {
    // 코드 블록 안의 빈 줄에서 ``` → 코드 블록 뒤 새 줄로 (아카커맨드가 모르면 이 결과를 버린다)
    if (block === 'pre' && lineStart && lineEnd && before === '```') return { length: 3, exit: true };
    if (block !== 'pre' && lineStart && before === '```') return { length: 3, block: 'pre' };
    if (lineStart && before === '# ') return { length: 2, block: 'h1' };
    return null;
  },
}, signal);
```

`ctx.block`(커서가 든 줄 요소의 태그)과 `{ length, exit: true }` 결과는 `client.supports('transformExit')`가 참인 아카커맨드에서만 쓸 수 있다.
코드 블록(`pre`) 안에서는 `before`·`lineStart`·`lineEnd`가 그 안의 지금 줄(앞의 줄바꿈 뒤) 기준이다.

정의에 `deletes: true`를 적으면 본문에서 인라인 서식(굵게·기울임·취소선·링크) 끝에 커서를 두고 Backspace를 쳤을 때도 부른다(`triggers`와 상관없이).
그때 `ctx.inputType`은 `'delete'`(글자를 칠 때는 `'insert'`), `ctx.inline`은 커서 바로 앞에서 끝나는 서식 요소 `{ tag: 'strong' | 'em' | 's' | 'a', text, href? }`
(겹친 서식이면 가장 안쪽 하나, `b`·`i`·`strike`·`del`은 `strong`·`em`·`s`로 맞춘다)다. `{ unwrap: { open, close } }`를 돌려주면 그 요소를 벗기고(안쪽 서식은 그대로)
앞뒤에 글자를 넣어 마크다운 글자로 푼다. 지운 한 글자는 `close`의 마지막 글자로 친다. 실행 취소 한 번에 벗기기 전으로 돌아가고, 결과가 없으면 평소처럼 한 글자를 지운다.

```js
client.registerTransform({
  places: ['body'],
  triggers: ['*'],
  deletes: true,
  transform({ inputType, inline }) {
    if (inputType === 'delete' && inline?.tag === 'strong') return { unwrap: { open: '**', close: '*' } }; // <strong>굵게</strong>| → **굵게*|
    if (inputType === 'delete' && inline?.tag === 'a') return { unwrap: { open: '[', close: `](${inline.href}` } };
    // ... 글자를 칠 때의 변환
    return null;
  },
}, signal);
```

`deletes`·`inputType`·`inline`·`unwrap`은 `client.supports('transformUnwrap')`가 참인 아카커맨드에서만 쓸 수 있다. 옛 아카커맨드는 `deletes`를 무시해 지우기에서 부르지 않는다.

## 라이브러리: 스크립트끼리 기능 주고받기

한 스크립트가 서비스를 제공(`provide`)하고 다른 스크립트가 그것을 호출해 쓴다(`use`). 메시지는 늘 아카커맨드를 거친다.
아카커맨드가 스크립트가 뜨는 순서(지연 로드)·사라짐·다시 뜸·버전 비교·안내를 맡으므로, 스크립트는 아래만 하면 된다.

```js
// 제공하는 스크립트 (id: 'calc-lib')
const client = createClient({ id: 'calc-lib', name: '계산 라이브러리', version: '1.2.0' });
client.provide(
  {
    name: 'calc-lib/calc', // `<이 스크립트 id>/<서비스>`
    version: '1.2.0',      // semver 또는 정수. 하위 호환되지 않게 바꾸면 major를 올린다
    description: '두 수 더하기 등',
    methods: {
      add: (a, b) => a + b,
      async slow(ms) {
        // this.signal: 호출한 쪽이 취소했거나 시간이 넘으면 abort, this.from: 호출한 스크립트 { id, name }
        await new Promise((r) => setTimeout(r, ms));
        return 'done';
      },
    },
  },
  signal, // abort되면 제공을 거두고, 쓰던 쪽은 missing이 된다
);

// 쓰는 스크립트: 꼭 필요하면 info.requires에 적는다 (없거나 버전이 맞지 않으면 아카커맨드가 안내 배너·설정 화면에 알린다)
const client = createClient({
  id: 'my-script',
  name: '내 스크립트',
  version: '1.0.0',
  requires: [{ service: 'calc-lib/calc', version: '1.0', name: '계산 라이브러리', installUrl: 'https://…/calc-lib.user.js' }],
});
const calc = client.use('calc-lib/calc'); // 필요한 버전은 requires에서 가져온다 (client.use(name, { version, signal })로 따로 줄 수도 있다)
await calc.call('add', 1, 2); // 3. 아직 없으면 생길 때까지 기다리고, 10초가 넘으면 거절
await calc.callWith('slow', [5000], { timeout: 1000, signal, wait: false });
calc.status; // 'waiting' | 'ready' | 'missing' | 'version' | 'unsupported'
calc.onChange((status) => { /* … */ }, signal);
```

- 인자와 돌려주는 값은 JSON으로 옮길 수 있는 값만 쓴다(함수·DOM·Map 금지). 파일은 `arca-command-client/protocol`의 `toWire`로 싣고 `fromWire`로 푼다.
- 제공 쪽에서 던지거나 거절하면 호출한 쪽의 Promise가 그 오류 글자로 거절된다.
- 같은 이름은 **먼저 등록한 스크립트**의 것이고, 이름 앞부분이 그 스크립트의 `id`와 같아야 받는다. 다만 페이지 스크립트도 같은 이벤트를 보낼 수 있으므로, 받은 인자와 `this.from`은 믿지 말고 모양을 확인해 쓴다.
- 버전은 npm의 caret(`^`) 규칙으로 맞춘다: `'1.2'`를 요구하면 `1.2.0` 이상 `2.0.0` 미만, `0.x`는 minor까지 같아야 한다.
- 아카커맨드가 라이브러리를 모르는 옛 판이면 `provide`는 처음 한 번 알리고 제공하지 않으며, `use`는 `unsupported`가 된다(`requires`가 있으면 `setupClientNotice`의 배너가 아카커맨드를 업데이트하라고 알린다). `client.supports('provide')`로 미리 볼 수 있다.
- 명령어 없이 라이브러리만 있는 스크립트도 설정 화면에 탭이 생기고 `라이브러리` 항목에 제공하는 것·쓰는 스크립트가 보인다.

## 라이선스

MIT
