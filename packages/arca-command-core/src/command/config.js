/**
 * 명령어 엔진 설정. 엔진은 어느 사이트에서 도는지 모르므로, 사이트에 맞출 것은 startCommands()로 받는다.
 *
 * @typedef {object} CommandConfig
 * @property {string[]} richFields   명령어를 바로 실행하는 contenteditable 칸의 선택자 (HTML을 넣을 수 있다)
 * @property {string[]} plainFields  명령어를 바로 실행하는 textarea 칸의 선택자
 * @property {() => boolean} isDark  사이트가 어두운 테마인지. 화면을 열 때마다 묻는다
 * @property {string} hostAttribute  엔진이 페이지에 붙이는 섀도 호스트에 달 속성 이름 (값은 화면 이름)
 * @property {About} about           설정 화면의 정보 보기에 보일 엔진 자신 (이름·버전·링크·새 버전 확인)
 * @property {((field: HTMLElement, html: string, opts: { removeFirst: boolean, settle?: () => void }) => boolean) | null} insertRich
 *   rich 칸의 지금 선택 영역을 html로 바꾼다 (사이트 에디터로 넣을 때). 처리하지 않았으면 false를 돌려주고, 엔진이 execCommand로 넣는다.
 *   removeFirst: 고른 글자를 먼저 지우고 그 상태도 실행 취소 단계로 남긴다 (명령어 결과. Ctrl+Z 한 번에 명령어를 치기 전으로)
 *   settle: 넣은 뒤 엔진이 커서 자리를 정리하는 함수 (인라인 요소 밖으로 빼기 등). 넣고 나서, 마지막 실행 취소 단계를 남기기 전에 부른다
 * @property {((field: HTMLElement, edit: () => void) => boolean) | null} editRich
 *   rich 칸을 엔진이 직접 고칠 때(입력 변환의 exit·unwrap, 지우기에서 결과가 없을 때 엔진이 지우는 한 글자) edit를 사이트 에디터의 실행 취소 단계로 감싸 부른다(앞뒤로 단계를 남긴다).
 *   처리하지 않았으면 edit를 부르지 않고 false를 돌려주고, 엔진이 그냥 부른다
 *
 * @typedef {object} About
 * @property {string} name
 * @property {string} version
 * @property {boolean} debug          디버그 빌드인지
 * @property {{ label: string, url: string }[]} [links]  바로 가기 (릴리스 노트·저장소 등)
 * @property {() => Promise<{ latest: string, newer: boolean, installUrl?: string }>} [checkUpdate]
 *   새 버전 확인. newer: 지금보다 새 버전이 있는지, installUrl: 업데이트하기가 열 주소
 */

/** @type {CommandConfig} */
const config = {
  richFields: [],
  plainFields: [],
  isDark: () => false,
  hostAttribute: 'data-command-ui',
  about: { name: '명령어 엔진', version: '', debug: false },
  insertRich: null,
  editRich: null,
};

/** @param {Partial<CommandConfig>} next */
export function configure(next) {
  Object.assign(config, next);
}

/** @returns {Readonly<CommandConfig>} */
export function getConfig() {
  return config;
}

/** 섀도 호스트를 만들고 이름 속성을 단다 @param {string} name */
export function createHost(name) {
  const host = document.createElement('div');
  host.setAttribute(config.hostAttribute, name);
  return host;
}

/** 화면을 열 때 호스트의 data-theme을 지금 사이트 테마로 맞춘다 @param {HTMLElement} host */
export function applyHostTheme(host) {
  host.dataset.theme = config.isDark() ? 'dark' : 'light';
}
