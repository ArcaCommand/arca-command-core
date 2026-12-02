import { fromWire } from 'arca-command-client/protocol';
import { client } from '../../client.js';
import { log } from '../../platform/log.js';

/** 테스트 A가 제공하는 서비스 (A의 features/test-library). B의 client.js에 requires로도 적었다 */
const CALC = 'arca-command-test/calc';

/** JSON 왕복 테스트 값 */
const SAMPLE = { n: 1.5, s: '가나 "따옴표"', arr: [1, null, true, 'x'], nested: { deep: [{ k: [] }] }, empty: {} };

/**
 * /tbl (테스트 B): 다른 스크립트(테스트 A)가 제공하는 라이브러리를 호출한다 (client.use).
 * 결과는 본문·댓글창에서는 명령어 글자 자리에 쓰고(`<span data-test="tbl">`), 명령어 팔레트에서는 알림으로 보인다.
 * - `/tbl 1 2`: add → `합 3`
 * - `/tbl json`: echo로 JSON 값 왕복 → `JSON 같음 (from 아카커맨드 테스트 B)`
 * - `/tbl 오류`: fail → `오류: calc.fail: …`
 * - `/tbl 시간`: hang을 1.5초 시간 제한으로 → `오류: 시간 초과 …`
 * - `/tbl 파일`: file → `파일 image/png 있음`
 * - `/tbl 바로 1 2`: 기다리지 않고 add (없으면 바로 거절)
 * - `/tbl 상태`: 상태 → `상태 ready v1.2.0`
 * @type {import('../index.js').Feature}
 */
export default {
  id: 'library-command',
  name: '/tbl 라이브러리 쓰기',
  description: '테스트 A가 제공하는 라이브러리(arca-command-test/calc)를 호출한다.',
  pages: ['list', 'article', 'write', 'edit', 'other'],
  places: ['body', 'comment', 'palette'],
  defaultEnabled: true,
  run({ signal }) {
    const calc = client.use(CALC, { signal });
    calc.onChange((status) => log(`calc 상태: ${status}${calc.version ? ` v${calc.version}` : ''}`), signal);

    /** @param {string} args @returns {Promise<string>} */
    async function result(args) {
      const [word = '', ...rest] = args.trim().split(/\s+/).filter(Boolean);
      try {
        if (word === '상태') return `상태 ${calc.status} v${calc.version ?? '-'}`;
        if (word === 'json') {
          const r = await calc.call('echo', SAMPLE);
          return JSON.stringify(r.value) === JSON.stringify(SAMPLE) ? `JSON 같음 (from ${r.from})` : `JSON 다름 ${JSON.stringify(r)}`;
        }
        if (word === '오류') return String(await calc.call('fail', '테스트'));
        if (word === '시간') return String(await calc.callWith('hang', [], { timeout: 1500 }));
        if (word === '파일') {
          const f = fromWire(await calc.call('file'));
          return `파일 ${f.type} ${f.size > 0 ? '있음' : '빔'}`;
        }
        const now = word === '바로';
        const [a = '1', b = '2'] = now ? rest : [word, ...rest].filter(Boolean);
        const sum = now ? await calc.callWith('add', [a, b], { wait: false }) : await calc.call('add', a, b);
        return `합 ${sum}`;
      } catch (e) {
        return `오류: ${e instanceof Error ? e.message : e}`;
      }
    }

    client.registerCommand(
      {
        name: 'tbl',
        places: ['body', 'comment', 'palette'],
        description: '라이브러리 호출 (테스트)',
        glyph: '📚',
        optionalArgs: true,
        args: { label: '할 일', type: '두 수 | json | 오류 | 시간 | 파일 | 바로 두 수 | 상태' },
        usage: 'Enter 호출',
        async enter(ctx) {
          const text = await result(ctx.args);
          const safe = text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
          return { write: { html: `<span data-test="tbl">${safe}</span>&nbsp;`, text: `${text} ` } };
        },
        async run({ args }) {
          client.toast(`tbl: ${await result(args)}`, 4000);
        },
      },
      signal,
    );
  },
};
