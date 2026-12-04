import { client } from '../client.js';

/** 세부 설정 `인사말`의 값과 넣을 글자 */
const GREETINGS = {
  hi: '안녕하세요!',
  thanks: '감사합니다!',
};

/**
 * `/hello`: 인사말을 넣는 예제 명령어.
 * - 글쓰기 본문·댓글창: 이름 뒤 Enter로 명령어 글자를 인사말로 바꾼다 (enter → write)
 * - 명령어 팔레트: 인사말을 토스트로 보인다 (run)
 * - 세부 설정: 넣을 인사말(select). 값은 콜백이 부를 때마다 ctx.options로 받는다
 * 명령어 스펙(CommandDef)은 arca-command-client의 JSDoc(createClient·registerCommand)에 있다.
 * @param {AbortSignal} signal abort되면 등록을 거둔다 (HMR)
 */
export default function helloCommand(signal) {
  client.registerCommand(
    {
      name: 'hello',
      title: '인사말 (/hello)',
      places: ['body', 'comment', 'palette'],
      description: '인사말 넣기',
      paletteDescription: '인사말을 알림으로 보이기',
      glyph: '👋',
      noArgs: true,
      options: [
        {
          key: 'greeting',
          label: '인사말',
          type: 'select',
          default: 'hi',
          choices: [
            { value: 'hi', label: GREETINGS.hi },
            { value: 'thanks', label: GREETINGS.thanks },
          ],
        },
      ],
      enter: ({ options }) => ({ write: GREETINGS[options.greeting] ?? GREETINGS.hi }),
      run: ({ options }) => client.toast(GREETINGS[options.greeting] ?? GREETINGS.hi, 2000),
    },
    signal,
  );
}
