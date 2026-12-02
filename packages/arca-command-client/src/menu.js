/**
 * 클라이언트 스크립트의 Tampermonkey 메뉴. 아카커맨드와 이어진 상태(client.status)에 따라 메뉴 하나를 바꿔 단다.
 * - ready: `설정` (설정 화면을 이 스크립트의 탭으로 연다)
 * - waiting: `⚠ 아카커맨드 필요` (잠깐 기다려도 이어지지 않을 때만. 누르면 무엇을 설치해야 하는지 알린다)
 * - mismatch: `⚠ 아카커맨드 버전이 맞지 않음` (누르면 어느 쪽을 업데이트해야 하는지 알린다)
 * GM API는 이 패키지가 가져오지 않으므로 스크립트가 register·unregister로 넘긴다.
 *
 * @param {ReturnType<typeof import('./index.js').createClient>} client
 * @param {{
 *   register: (name: string, fn: () => void) => unknown,
 *   unregister: (id: any) => void,
 *   signal: AbortSignal,
 *   waitMs?: number,
 * }} options
 *   register·unregister: GM_registerMenuCommand·GM_unregisterMenuCommand. signal: abort되면 메뉴를 뗀다.
 *   waitMs: 이만큼 이어지지 않으면 `아카커맨드 필요`를 보인다 (기본 2초. 스크립트가 뜨는 순서는 정해져 있지 않다)
 */
export function setupClientMenu(client, { register, unregister, signal, waitMs = 2000 }) {
  const name = client.info.name;
  /** @type {unknown} */
  let id = null;
  let timer = 0;

  const clear = () => {
    clearTimeout(timer);
    if (id !== null) unregister(id);
    id = null;
  };

  /** @param {import('./index.js').Status} status */
  function show(status) {
    clear();
    if (signal.aborted) return;
    if (status === 'ready') {
      id = register('설정', () => client.openSettings());
    } else if (status === 'mismatch') {
      id = register('⚠ 아카커맨드 버전이 맞지 않음', () => {
        const m = client.mismatch;
        const which = m && m.host < m.client ? '아카커맨드' : name;
        alert(`${name}과(와) 아카커맨드의 메시지 프로토콜 버전이 맞지 않아 ${name}이(가) 동작하지 않습니다` +
          `${m ? ` (아카커맨드 ${m.host}, ${name} ${m.client})` : ''}.\n${which}을(를) 업데이트한 뒤 페이지를 새로 고치세요.`);
      });
    } else {
      timer = setTimeout(() => {
        if (signal.aborted || client.status !== 'waiting') return;
        id = register('⚠ 아카커맨드 필요', () => {
          alert(`${name}은(는) 아카커맨드 유저스크립트가 있어야 동작합니다.\n아카커맨드를 설치하고 켠 뒤 페이지를 새로 고치세요.`);
        });
      }, waitMs);
    }
  }

  show(client.status);
  client.onStatus(show, signal);
  signal.addEventListener('abort', clear, { once: true });
}
