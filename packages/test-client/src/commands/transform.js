import { client } from '../client.js';

/**
 * /tmd: 입력 변환(client.registerTransform)을 테스트한다. 이름 뒤 Enter로 켜고 끄는 마크다운 입력 모드.
 * - `**글자**`의 닫는 `*`를 치면 → 본문은 `<strong data-test="tmd">글자</strong>`, 댓글창은 `[글자]`.
 *   이어 친 글자는 아카커맨드가 굵은 글씨 밖에 넣는다(인라인 요소로 끝나는 write)
 * - 줄 처음의 `# ` → 그 줄을 제목(h1)으로 (본문만), `- ` → 목록(ul)으로 (본문만)
 * - 줄에 `::: `만 치면 → 그 줄을 접기(<details>)로, 커서는 접기 제목에 (본문만. line 결과)
 * - 줄 처음의 ``` → 그 줄을 코드 블록(pre)으로, 코드 블록 안의 빈 줄에서 ``` → 코드 블록 뒤 새 줄로 (본문만. block 문맥·exit 결과)
 * - 굵은 글씨 끝에서 Backspace → `**글자*`로 풀고, 링크 끝에서는 `[글자](주소`로 (본문만. deletes·inline 문맥·unwrap 결과)
 * 명령어로 켜 두는 기능이라 설정 화면에서 명령어를 끄면 모드도 끈다.
 * @param {AbortSignal} signal
 */
export default function transformCommand(signal) {
  /** 켜 둔 모드의 정리 신호 (꺼져 있으면 null) @type {AbortController | null} */
  let mode = null;

  const stop = () => {
    mode?.abort();
    mode = null;
  };

  const start = () => {
    mode = new AbortController();
    signal.addEventListener('abort', stop, { once: true });
    client.registerTransform(
      {
        places: ['body', 'comment'],
        triggers: [' ', '*', '`'],
        deletes: true,
        transform({ before, lineStart, lineEnd, rich, block, inputType, inline }) {
          if (inputType === 'delete') {
            if (inline?.tag === 'strong') return { unwrap: { open: '**', close: '*' } };
            if (inline?.tag === 'a') return { unwrap: { open: '[', close: `](${inline.href ?? ''}` } };
            return null;
          }
          const bold = before.match(/\*\*([^*\s][^*]*)\*\*$/);
          if (bold) return { length: bold[0].length, write: { html: `<strong data-test="tmd">${escapeHtml(bold[1])}</strong>`, text: `[${bold[1]}]` } };
          if (rich && lineStart && lineEnd && before === '::: ') {
            return { line: { html: '<details data-test="tmd" open><summary><span data-caret></span></summary><p><br></p></details>', text: '' } };
          }
          if (rich && lineStart && before === '```') {
            if (block !== 'pre') return { length: 3, block: 'pre' };
            if (lineEnd && client.supports('transformExit')) return { length: 3, exit: true };
          }
          if (rich && lineStart && before === '# ') return { length: 2, block: 'h1' };
          if (rich && lineStart && before === '- ') return { length: 2, block: 'ul' };
          return null;
        },
      },
      mode.signal,
    );
  };

  const handle = client.registerCommand(
    {
      name: 'tmd',
      places: ['body', 'comment'],
      description: '마크다운 입력 모드 켜기/끄기 (테스트)',
      glyph: '✍️',
      noArgs: true,
      enter() {
        if (mode) stop();
        else start();
        client.toast(`tmd: 마크다운 입력 모드 ${mode ? '켬' : '끔'}`, 1500);
        return { remove: true };
      },
    },
    signal,
  );
  // 명령어를 끄면 모드도 끈다 (다시 켤 때 되살리지는 않는다)
  handle.onEnabled((on) => !on && stop(), signal);
}

/** @param {string} s */
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
