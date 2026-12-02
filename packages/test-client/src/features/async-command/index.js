import { client } from '../../client.js';

/** 처음 호출할 때 받기 시작해 이만큼 뒤에 끝나는 데이터 */
const LOAD_MS = 1200;
const WORDS = ['하나', '둘', '셋'];

/**
 * /tasync: 늦게 오는 데이터를 테스트한다.
 * - 처음에는 후보 대신 힌트({ hint })를 보이고, 데이터가 오면 refresh()로 열린 목록을 다시 맞춘다
 * - suggest가 Promise를 돌려준다
 * @type {import('../index.js').Feature}
 */
export default {
  id: 'async-command',
  name: '/tasync 늦은 데이터',
  description: '후보 대신 힌트 보이기·Promise 후보·refresh()를 테스트한다.',
  pages: ['list', 'article', 'write', 'edit', 'other'],
  places: ['body', 'comment'],
  defaultEnabled: true,
  run({ signal }) {
    /** @type {string[] | null} */
    let data = null;
    let loading = false;
    const cmd = client.registerCommand(
      {
        name: 'tasync',
        places: ['body', 'comment'],
        description: '늦게 오는 후보 (테스트)',
        glyph: '⏳',
        optionalArgs: true,
        enter: 'list',
        suggest({ args }) {
          if (!data) {
            if (!loading) {
              loading = true;
              setTimeout(() => {
                if (signal.aborted) return;
                data = WORDS;
                cmd.refresh();
              }, LOAD_MS);
            }
            return { hint: '불러오는 중…' };
          }
          const words = data;
          return new Promise((resolve) => {
            setTimeout(() => resolve(words.filter((w) => w.includes(args.trim())).map((w) => ({ label: `늦은 ${w}`, value: w }))), 50);
          });
        },
        pick(choice) {
          return { write: { html: `<span data-test="tasync">tasync ${choice.value}</span>&nbsp;`, text: `tasync ${choice.value} ` } };
        },
      },
      signal,
    );
  },
};
