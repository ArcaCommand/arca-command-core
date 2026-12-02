/* global __DEBUG_BUILD__ */
import { log } from './log.js';

/**
 * 디버그 빌드 테스트용: 스크립트가 늦게 뜨거나 없는 것을 모킹한다. 배포 빌드에서는 늘 바로 true다.
 * 사이트 localStorage의 `arca-command:debug-start:<id>` 값을 본다 (테스트 스크립트가 넣고 페이지를 새로 고친다).
 * - 'off': 시작하지 않는다 (false)
 * - 숫자: 그만큼(ms) 늦게 시작한다
 * @param {string} id 스크립트 id (arca-command·holo-assist·arca-essential)
 * @returns {Promise<boolean>} 시작할지
 */
export function debugGate(id) {
  if (!__DEBUG_BUILD__) return Promise.resolve(true);
  let value = null;
  try {
    value = localStorage.getItem(`arca-command:debug-start:${id}`);
  } catch {
    // 저장소를 못 쓰면 바로 시작한다
  }
  if (value === 'off') {
    log(`테스트: 시작하지 않음 (${id})`);
    return Promise.resolve(false);
  }
  const ms = Number(value);
  if (!(ms > 0)) return Promise.resolve(true);
  log(`테스트: ${ms}ms 늦게 시작 (${id})`);
  return new Promise((resolve) => setTimeout(() => resolve(true), ms));
}
