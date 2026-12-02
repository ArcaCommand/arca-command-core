import { client } from '../client.js';

const CHOICES = [
  { label: '글자로 바꾸기', value: 'write', glyph: '✏️' },
  { label: '지우기', value: 'remove', glyph: '🧹' },
  { label: '그리드 열기', value: 'grid', glyph: '🔳' },
  { label: '늦게 바꾸기', value: 'later', glyph: '⏱️' },
  { label: '아무것도 안 함', value: 'none', glyph: '🙈' },
];

/**
 * /tresult: 고른 뒤 할 일(결과 값)을 모두 테스트한다.
 * - 인자 없이 Enter → 목록(enter: 'list')
 * - write(HTML·글자) / remove / open: 'grid' / Promise로 늦게 write / 아무것도 돌려주지 않음
 * - 설정 화면에는 /tresult 대신 title로 보인다
 * @param {AbortSignal} signal
 */
export default function resultCommand(signal) {
  client.registerCommand(
    {
      name: 'tresult',
      title: '결과 모양 (테스트)',
      places: ['body', 'comment'],
      description: '고른 뒤 할 일 (테스트)',
      glyph: '🎯',
      optionalArgs: true,
      enter: 'list',
      list: { verb: '실행' },
      suggest({ args }) {
        const q = args.trim();
        return CHOICES.filter((c) => !q || c.label.includes(q)).map((c) => ({ ...c }));
      },
      pick(choice) {
        switch (choice.value) {
          case 'write':
            return { write: { html: '<i data-test="tresult">tresult</i>&nbsp;', text: 'tresult ' } };
          case 'remove':
            return { remove: true };
          case 'grid':
            return { open: 'grid' };
          case 'later':
            return new Promise((resolve) => setTimeout(() => resolve({ write: { html: '<i data-test="tresult-later">later</i>&nbsp;', text: 'later ' } }), 400));
          default:
            client.toast('tresult: 아무것도 안 함', 1500);
            return undefined;
        }
      },
    },
    signal,
  );
}
