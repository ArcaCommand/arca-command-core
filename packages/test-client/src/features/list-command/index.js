import { client } from '../../client.js';
import { fruitById, fruitLabel, searchFruits } from '../test-module/api.js';

const ALL_PLACES = /** @type {import('../index.js').Place[]} */ (['body', 'comment', 'palette']);

/**
 * /tlist: 후보 목록의 기본을 테스트한다.
 * - 검색어(args)·옵션 플래그(-u, 값을 받는 -n)·별명(/테스트목록)·맞은 자리(hit)·칩·설명·이모지
 * - 고르면 본문은 HTML, 댓글창은 글자로 바꿔 쓴다 (write)
 * - Ctrl+Enter: 목록을 둔 채 알림만 (list.ctrlEnter)
 * - 명령어 팔레트: 실행하면 알림 (run)
 * - 세부 설정: 이모지 보이기(toggle)·넣는 모양(select). 바꾸면 기능이 다시 실행된다
 * @type {import('../index.js').Feature}
 */
export default {
  id: 'list-command',
  name: '/tlist 목록',
  description: '후보 목록·옵션·검색어·Ctrl+Enter·명령어 팔레트 실행을 테스트한다.',
  pages: ['list', 'article', 'write', 'edit', 'other'],
  places: ALL_PLACES,
  defaultEnabled: true,
  requires: ['test-module'],
  options: [
    { key: 'glyph', label: '후보에 이모지 보이기', type: 'toggle', default: true },
    {
      key: 'style',
      label: '본문에 넣는 모양',
      type: 'select',
      default: 'bold',
      choices: [
        { value: 'bold', label: '굵게' },
        { value: 'plain', label: '그냥' },
      ],
    },
  ],
  run({ signal, options }) {
    client.registerCommand(
      {
        name: 'tlist',
        aliases: ['테스트목록'],
        places: ALL_PLACES,
        description: '과일 후보 목록 (테스트)',
        paletteDescription: '고른 과일을 알림으로 (테스트)',
        glyph: '🧪',
        args: { label: '검색어', type: '과일 이름 | 영어 이름' },
        flags: [
          { key: 'u', description: '영어 이름을 대문자로' },
          { key: 'n', description: '후보 수를 줄인다', value: '개수' },
        ],
        list: { title: '과일', empty: '맞는 과일이 없습니다', verb: '넣기', ctrlEnter: '알림만 보이기' },
        suggest({ args, flags }) {
          const n = flags.n === undefined ? 0 : Number(flags.n);
          if (flags.n !== undefined && !(n > 0)) return { hint: '-n에는 1 이상의 숫자를 적습니다' };
          const found = searchFruits(args);
          return (n ? found.slice(0, n) : found).map(({ fruit, hit }) => ({
            label: fruitLabel(fruit),
            detail: fruit.group,
            chip: fruit.group,
            hit,
            glyph: options.glyph ? fruit.glyph : undefined,
            value: fruit.id,
          }));
        },
        pick(choice, ctx) {
          const f = fruitById(String(choice.value));
          if (!f) return undefined;
          if (ctx.ctrl) {
            client.toast(`tlist: ${f.ko} (Ctrl+Enter)`, 2000);
            return undefined;
          }
          const en = ctx.flags.u ? f.id.toUpperCase() : f.id;
          const html = options.style === 'bold' ? `<b data-test="tlist">${f.ko} ${en}</b>&nbsp;` : `${f.ko} ${en}&nbsp;`;
          return { write: { html, text: `${f.ko} ${en} ` } };
        },
        run({ args, choice }) {
          const f = choice ? fruitById(String(choice.value)) : null;
          client.toast(`tlist: ${f ? f.ko : args || '(고른 것 없음)'}`, 3000);
        },
      },
      signal,
    );
  },
};
