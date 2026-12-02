// 브리지 테스트의 가짜 화면 모듈 (bridge-harness.js). bridge.js를 import하지 않아야 순환하지 않는다

/** 가짜 설정 화면 모듈이 받은 것 */
export const settings = {
  /** 등록된 설정 탭 @type {any[]} */
  scripts: [],
  /** @type {() => any[]} */
  connections: () => [],
  refreshes: 0,
  /** openSettings로 연 탭 id @type {(string | undefined)[]} */
  opened: [],
};

export const settingsModule = {
  registerSettings(script, signal) {
    if (signal.aborted) return;
    settings.scripts.push(script);
    signal.addEventListener('abort', () => settings.scripts.splice(settings.scripts.indexOf(script), 1), { once: true });
  },
  refreshSettings: () => void (settings.refreshes += 1),
  openSettings: (id) => void settings.opened.push(id),
  setConnections: (fn) => void (settings.connections = fn),
};

/** 가짜 안내 배너가 받은 마지막 항목 */
export const notice = { /** @type {any[]} */ entries: [] };

export const noticeModule = {
  LibraryNotice: class {
    update(entries) {
      notice.entries = entries;
    }
  },
};
