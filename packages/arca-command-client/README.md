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
| `arca-command-client` | `createClient`·`setupClientMenu`·`setupClientNotice`·`THEME_CSS`·`PAGE`, 명령어·설정 규격 타입(JSDoc) |
| `arca-command-client/protocol` | 메시지 규약(이벤트 이름·규약 버전 등) |
| `arca-command-client/theme` | 아카커맨드 화면과 같은 색 변수(`THEME_CSS`) |

규격은 `src/index.js`의 JSDoc에 있다. 사용자의 브라우저에 아카커맨드가 설치되어 있어야 동작한다.

## 라이선스

MIT
