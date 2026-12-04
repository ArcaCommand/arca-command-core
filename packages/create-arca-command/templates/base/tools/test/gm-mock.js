/**
 * 유닛 테스트용 가짜 GM API (vitest.config.js에서 `$`를 이 파일로 바꾼다).
 * 값은 메모리에만 두고, 테스트마다 `resetGM()`으로 비운다.
 * 다른 탭에서 값이 바뀐 것은 `emitRemoteChange(name, value)`로 흉내 낸다.
 * 코드에서 새 GM_* API를 쓰면 여기에도 더한다.
 */

/** @type {Map<string, unknown>} */
const values = new Map();
/** @type {Map<number, { name: string, fn: Function }>} */
const listeners = new Map();
let nextId = 1;

const clone = (v) => (v === undefined ? undefined : structuredClone(v));

function notify(name, oldValue, newValue, remote) {
  for (const l of [...listeners.values()]) if (l.name === name) l.fn(name, oldValue, newValue, remote);
}

export function GM_getValue(name, fallback) {
  return values.has(name) ? clone(values.get(name)) : fallback;
}

export function GM_setValue(name, value) {
  const old = values.get(name);
  values.set(name, clone(value));
  notify(name, old, clone(value), false);
}

export function GM_deleteValue(name) {
  const old = values.get(name);
  values.delete(name);
  notify(name, old, undefined, false);
}

export function GM_addValueChangeListener(name, fn) {
  const id = nextId++;
  listeners.set(id, { name, fn });
  return id;
}

export function GM_removeValueChangeListener(id) {
  listeners.delete(id);
}

/** Tampermonkey 메뉴: 등록한 것만 기록한다 */
export const menuCommands = new Map();
export function GM_registerMenuCommand(caption, fn) {
  const id = nextId++;
  menuCommands.set(id, { caption, fn });
  return id;
}
export function GM_unregisterMenuCommand(id) {
  menuCommands.delete(id);
}

/** 저장된 값·리스너·메뉴를 모두 비운다 */
export function resetGM() {
  values.clear();
  listeners.clear();
  menuCommands.clear();
}

/** 다른 탭에서 값이 바뀐 것처럼 저장하고 알린다 */
export function emitRemoteChange(name, value) {
  const old = values.get(name);
  values.set(name, clone(value));
  notify(name, old, clone(value), true);
}
