/**
 * 명령어 엔진 설정. 엔진은 어느 사이트에서 도는지 모르므로, 사이트에 맞출 것은 startCommands()로 받는다.
 *
 * @typedef {object} CommandConfig
 * @property {string[]} richFields   명령어를 바로 실행하는 contenteditable 칸의 선택자 (HTML을 넣을 수 있다)
 * @property {string[]} plainFields  명령어를 바로 실행하는 textarea 칸의 선택자
 * @property {() => boolean} isDark  사이트가 어두운 테마인지. 화면을 열 때마다 묻는다
 * @property {string} hostAttribute  엔진이 페이지에 붙이는 화면 호스트에 달 속성 이름 (값은 화면 이름)
 */

/** @type {CommandConfig} */
const config = {
  richFields: [],
  plainFields: [],
  isDark: () => false,
  hostAttribute: 'data-command-ui',
};

/** @param {Partial<CommandConfig>} next */
export function configure(next) {
  Object.assign(config, next);
}

/** @returns {Readonly<CommandConfig>} */
export function getConfig() {
  return config;
}

/** 화면 호스트를 만들고 이름 속성을 단다 @param {string} name */
export function createHost(name) {
  const host = document.createElement('div');
  host.setAttribute(config.hostAttribute, name);
  return host;
}

/** 화면을 열 때 호스트의 data-theme을 지금 사이트 테마로 맞춘다 @param {HTMLElement} host */
export function applyHostTheme(host) {
  host.dataset.theme = config.isDark() ? 'dark' : 'light';
}
