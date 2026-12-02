import { error } from '../../platform/log.js';
import { onCommandsChange } from '../registry.js';
import { isTypingTarget } from '../../platform/dom.js';
import { Palette } from './palette.js';

/**
 * 명령어 팔레트. 입력 필드가 아닌 곳에서 `/`를 누르면 화면 중앙에 띄운다. 모든 페이지에서 main.js가 시작한다.
 * 글쓰기 본문·댓글창에서는 각 명령어가 그 자리에서 바로 동작하므로 여기서 다루지 않는다(명령어 목록 commands/list).
 * 검색창·제목 등 그 밖의 입력 필드에서는 `/`를 그대로 입력한다.
 * @param {AbortSignal} signal abort되면(HMR) 팔레트와 핸들러를 거둔다
 */
export function setupCommandPalette(signal) {
  const palette = new Palette((e, command) => error(`명령어 오류: /${command.name}`, e));
  onCommandsChange(() => palette.refresh(), signal);

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== '/' || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
      if (palette.isOpen || isTypingTarget(e)) return;
      // 사이트·브라우저의 `/` 단축키(Firefox 빠른 찾기 등)보다 먼저 받아 막는다
      e.preventDefault();
      e.stopImmediatePropagation();
      palette.open('/');
    },
    { capture: true, signal },
  );
  signal.addEventListener('abort', () => palette.destroy(), { once: true });
}
