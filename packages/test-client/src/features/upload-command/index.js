import { client } from '../../client.js';
import { drawBadge } from '../test-module/api.js';
import { log } from '../../platform/log.js';

/**
 * 그림 하나를 만들어 올리고 본문 커서 자리에 넣는다. 진행 상황은 계속 보이는 알림(ms 0)으로, 끝나면 지운다
 * (시험 브라우저는 아카라이브로 가는 쓰기 요청을 막으므로 거기서는 "올리지 못함"이 맞다)
 */
async function uploadBadge() {
  const blob = await drawBadge('#3d5afe', 'T', 240);
  client.toast('tupload: 올리는 중…', 0);
  try {
    const [res] = await client.upload([blob], { onProgress: (done) => client.toast(`tupload: ${done}장 올림`, 0) });
    await client.insertHtml(`<img src="${res.link}" data-test="tupload">`);
    client.toast('tupload: 올림', 2000);
  } catch (e) {
    log('tupload: 올리지 못함', e instanceof Error ? e.message : e);
    client.toast(`tupload: 올리지 못함 (${e instanceof Error ? e.message : e})`, 4000);
  }
}

/**
 * /tupload: 그림 올리기(upload)·진행 알림(toast ms 0)·본문에 넣기를 시험한다. 글쓰기 본문에서만
 * @type {import('../index.js').Feature}
 */
export default {
  id: 'upload-command',
  name: '/tupload 그림 올리기',
  description: '그림 올리기·진행 알림·본문에 넣기를 시험한다. 실제로 아카라이브에 그림을 올린다(글을 등록하지는 않는다).',
  pages: ['write', 'edit'],
  places: ['body'],
  defaultEnabled: true,
  run({ signal }) {
    client.registerCommand(
      {
        name: 'tupload',
        places: ['body'],
        description: '시험 그림 올리기 (시험)',
        glyph: '🖼️',
        noArgs: true,
        enter() {
          // 엔진이 명령어 글자를 지운 뒤 그 자리에 넣는다
          setTimeout(() => {
            if (!signal.aborted) uploadBadge();
          }, 0);
          return { remove: true };
        },
      },
      signal,
    );
  },
};
