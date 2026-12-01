import { GM_registerMenuCommand, GM_unregisterMenuCommand } from '$';
import { detectPage, PAGE } from './site/page.js';
import { followSiteTheme, isDarkPage, HOST_ATTRIBUTE } from './site/theme.js';
import { RICH_EDITOR, COMMENT_BOX } from './site/fields.js';
import { uploadAll } from './site/upload.js';
import { insertHtml, saveUndo } from './site/editor.js';
import { showToast, removeToast } from './ui/toast.js';
import { startCommands, openSettings, fromWire, PROTOCOL } from './command/index.js';

/**
 * 아카커맨드: 명령어 엔진을 아카라이브에 맞춰 시작한다. 사이트 지식(페이지 종류·테마·입력 칸·에디터·그림 올리기)은 여기만 가지고,
 * 명령어를 등록하는 스크립트(command-client)에는 규약으로 준다:
 * - 페이지 종류·테마: ready에 싣고, 테마가 바뀌면 알린다 (client.page·client.isDark())
 * - 화면 호스트 속성: 그 속성이 달린 요소는 여기서 사이트 테마를 따라가게 한다 (client.hostAttribute)
 * - 알림·그림 올리기·본문 넣기·실행 취소 단계: services로 부르게 한다 (client.toast·upload·insertHtml·saveUndo)
 * @param {AbortSignal} signal abort되면(HMR) 엔진과 처리기를 거둔다
 */
export function startHost(signal) {
  const page = detectPage();
  const bridge = startCommands({
    richFields: [RICH_EDITOR],
    plainFields: [COMMENT_BOX],
    isDark: isDarkPage,
    hostAttribute: HOST_ATTRIBUTE,
    // 입력 칸 명령어는 바로 실행하는 입력 칸이 있는 페이지에서만
    fields: [PAGE.WRITE, PAGE.EDIT, PAGE.ARTICLE].includes(page.type),
    info: { page },
    services: {
      toast: ({ text, ms }) => showToast(String(text), typeof ms === 'number' ? ms : undefined),
      removeToast: () => removeToast(),
      upload: ({ files }, { progress, signal: callSignal }) =>
        uploadAll(files.map(fromWire), { signal: callSignal, onProgress: progress }),
      insertHtml: ({ html }) => insertHtml(html),
      saveUndo: () => saveUndo(),
    },
    // 규약 버전이 다른 스크립트는 잇지 않고 알린다
    onMismatch: ({ name, version }, protocol) =>
      showToast(`${name} ${version}은(는) 이 아카커맨드와 버전이 맞지 않아 동작하지 않습니다 (${protocol < PROTOCOL ? name : '아카커맨드'}를 업데이트하세요)`, 8000),
    signal,
  });
  // 열린 화면이 사이트 테마 변경을 바로 따라가게 하고, 이어진 스크립트에도 알린다
  followSiteTheme(signal, bridge.themeChanged);
  signal.addEventListener('abort', () => removeToast(), { once: true });

  const menuId = GM_registerMenuCommand('설정', () => openSettings());
  signal.addEventListener('abort', () => GM_unregisterMenuCommand(menuId), { once: true });
}
