import { client } from '../../client.js';

/**
 * /tb (테스트 B): 스크립트가 여럿 이어질 때를 보는 작은 명령어. 본문·댓글창에서는 Enter로 `B`를 넣고, 명령어 팔레트에서는 알림
 * @type {import('../index.js').Feature}
 */
export default {
  id: 'second-command',
  name: '/tb 두 번째 스크립트',
  description: '두 번째 테스트 스크립트의 명령어. 여러 스크립트가 함께 이어지는지 본다.',
  pages: ['list', 'article', 'write', 'edit', 'other'],
  places: ['body', 'comment', 'palette'],
  defaultEnabled: true,
  run({ signal }) {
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
  },
};
