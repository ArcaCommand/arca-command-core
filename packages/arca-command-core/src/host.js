/* global __BUILD_VERSION__, __DEBUG_BUILD__, __REPO_URL__ */
import { GM_registerMenuCommand, GM_unregisterMenuCommand } from '$';
import { detectPage, PAGE } from './site/page.js';
import { followSiteTheme, isDarkPage, HOST_ATTRIBUTE } from './site/theme.js';
import { RICH_EDITOR, COMMENT_BOX } from './site/fields.js';
import { uploadAll } from './site/upload.js';
import { insertHtml, saveUndo, replaceSelectionHtml, editInUndo } from './site/editor.js';
import { showToast, removeToast } from './ui/toast.js';
import { startCommands, openSettings, fromWire, PROTOCOL } from './command/index.js';
import { httpGet } from './platform/http.js';
import { parseVersion, versionText } from 'arca-command-client/protocol';

/**
 * 아카커맨드: 명령어 엔진을 아카라이브에 맞춰 시작한다. 사이트 지식(페이지 종류·테마·입력 필드·에디터·이미지 업로드)은 여기만 가지고,
 * 명령어를 등록하는 스크립트(command-client)에는 프로토콜로 준다:
 * - 페이지 종류·테마: ready에 싣고, 테마가 바뀌면 알린다 (client.page·client.isDark())
 * - 섀도 호스트 속성: 그 속성이 달린 요소는 여기서 사이트 테마를 따라가게 한다 (client.hostAttribute)
 * - 엔진이 본문에 HTML을 넣을 때(명령어·입력 변환의 write.html)는 글쓰기 에디터로 넣게 한다 (insertRich)
 * - 엔진이 본문 DOM을 직접 고칠 때(입력 변환의 exit·unwrap)는 글쓰기 에디터의 실행 취소 단계로 감싼다 (editRich)
 * - 토스트·이미지 업로드·본문 넣기·실행 취소 단계: services로 호출하게 한다 (client.toast·upload·insertHtml·saveUndo)
 * @param {AbortSignal} signal abort되면(HMR) 엔진과 핸들러를 거둔다
 */
export function startHost(signal) {
  const page = detectPage();
  const bridge = startCommands({
    richFields: [RICH_EDITOR],
    plainFields: [COMMENT_BOX],
    isDark: isDarkPage,
    hostAttribute: HOST_ATTRIBUTE,
    // 본문에 HTML을 넣을 때는 글쓰기 에디터로 (군더더기 스타일 없이, 에디터의 실행 취소 단계로)
    insertRich: replaceSelectionHtml,
    // 본문을 직접 고칠 때는 앞뒤로 에디터의 실행 취소 단계를 (Ctrl+Z 한 번에 고치기 전으로)
    editRich: editInUndo,
    about: {
      name: '아카커맨드',
      version: __BUILD_VERSION__,
      debug: __DEBUG_BUILD__,
      links: [
        { label: '릴리스 노트', url: `${__REPO_URL__}/releases` },
        { label: '저장소', url: __REPO_URL__ },
      ],
      checkUpdate,
    },
    // 입력 필드 명령어는 바로 실행하는 입력 필드가 있는 페이지에서만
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
    // 프로토콜 버전이 다른 스크립트는 연결하지 않고 알린다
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

/**
 * 새 버전 확인 (설정 화면의 정보 보기). GitHub의 최신 Release 태그(`v<버전>`)와 지금 버전을 견준다.
 * 업데이트하기는 최신 Release의 ArcaCommand.user.js를 열어 Tampermonkey가 설치 화면을 띄우게 한다
 * @returns {Promise<{ latest: string, newer: boolean, installUrl: string }>}
 */
async function checkUpdate() {
  const repo = new URL(__REPO_URL__).pathname.replace(/^\/|\/$/g, '');
  const res = await httpGet(`https://api.github.com/repos/${repo}/releases/latest`, { timeout: 10000 });
  if (res.status !== 200) throw new Error(`GitHub 응답 ${res.status}`);
  const tag = String(JSON.parse(res.responseText).tag_name ?? '');
  const latest = parseVersion(tag.replace(/^v/, ''));
  if (!latest) throw new Error(`알 수 없는 태그: ${tag}`);
  const now = parseVersion(__BUILD_VERSION__) ?? [0, 0, 0];
  const i = latest.findIndex((x, j) => x !== now[j]);
  return {
    latest: versionText(latest.join('.')),
    newer: i >= 0 && latest[i] > now[i],
    installUrl: `${__REPO_URL__}/releases/latest/download/ArcaCommand.user.js`,
  };
}
