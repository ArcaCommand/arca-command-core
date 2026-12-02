import { client } from '../client.js';

/**
 * /tb (테스트 B): 스크립트가 여럿 이어질 때를 보는 작은 명령어. 본문·댓글창에서는 Enter로 `B`를 넣고, 명령어 팔레트에서는 알림
 * @param {AbortSignal} signal
 */
export default function secondCommand(signal) {
  client.registerCommand(
    {
      name: 'tb',
      places: ['body', 'comment', 'palette'],
      description: '두 번째 스크립트 (테스트)',
      glyph: '🅱️',
      noArgs: true,
      enter: () => ({ write: { html: '<span data-test="tb">B</span>&nbsp;', text: 'B ' } }),
      run() {
        client.toast('tb: 실행', 2000);
      },
    },
    signal,
  );
}
