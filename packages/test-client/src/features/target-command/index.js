import { client } from '../../client.js';

/**
 * /ttarget: 입력 필드를 직접 다루는 명령어를 테스트한다 (ctx.target()).
 * - 본문: 명령어 글자를 지우고(remove) 실행 취소 단계를 남긴 뒤(saveUndo) 커서 자리에 HTML을 넣는다(insertHtml)
 * - 댓글창: 명령어 글자를 지우고 그 자리에 글자를 친다
 * - 인자 없이 이름 뒤 Enter로만 실행 (noArgs)
 * @type {import('../index.js').Feature}
 */
export default {
  id: 'target-command',
  name: '/ttarget 입력 필드 다루기',
  description: '명령어 글자의 자리(target)·본문에 넣기(insertHtml)·실행 취소 단계(saveUndo)를 테스트한다.',
  pages: ['article', 'write', 'edit'],
  places: ['body', 'comment'],
  defaultEnabled: true,
  run({ signal }) {
    client.registerCommand(
      {
        name: 'ttarget',
        places: ['body', 'comment'],
        description: '그 자리에 직접 넣기 (테스트)',
        glyph: '📍',
        noArgs: true,
        enter(ctx) {
          // 호출한 그때(동기로) 자리를 받는다
          const t = ctx.target();
          if (!t) {
            client.toast('ttarget: 명령어 자리를 찾지 못함', 2000);
            return undefined;
          }
          if (!t.remove()) return undefined;
          if (ctx.rich) {
            client.saveUndo();
            client.insertHtml('<span data-test="ttarget">ttarget 넣음</span>&nbsp;').catch((e) => client.toast(`ttarget: ${e.message}`, 3000));
          } else {
            t.field.focus();
            document.execCommand('insertText', false, 'ttarget 넣음 ');
          }
          return undefined;
        },
      },
      signal,
    );
  },
};
