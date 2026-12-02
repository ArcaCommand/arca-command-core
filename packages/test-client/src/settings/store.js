import { createStore } from '../platform/storage.js';

/**
 * 기능별 켜기/끄기 값과 세부 설정 값.
 * - `settings:enabled`: `{ 기능-id: true|false }`
 * - `settings:options`: `{ 기능-id: { 설정-key: 값 } }`
 * 둘 다 사용자가 기본값과 다르게 바꾼 것만 저장한다. 그래서 나중에 기능의 기본값을 바꾸면
 * 사용자가 손대지 않은 값에는 새 기본값이 그대로 적용된다.
 *
 * @typedef {import('../features/index.js').Feature} Feature
 * @typedef {import('../features/index.js').FeatureOption} FeatureOption
 */

const store = createStore('settings');
const ENABLED = 'enabled';
const OPTIONS = 'options';

/** @param {string} key @returns {Record<string, any>} */
function read(key) {
  const v = store.get(key, {});
  return v && typeof v === 'object' ? v : {};
}

/** 켜져 있는지. 의존 모듈(library)은 스스로 켜고 끄지 않으므로 늘 켜져 있다 @param {Feature} feature */
export function isFeatureEnabled(feature) {
  if (feature.library) return true;
  const v = read(ENABLED)[feature.id];
  return typeof v === 'boolean' ? v : feature.defaultEnabled;
}

/** @param {Feature} feature @param {boolean} enabled */
export function setFeatureEnabled(feature, enabled) {
  if (feature.library) return;
  const all = read(ENABLED);
  // 기본값과 같으면 저장하지 않는다 (기본값이 바뀌면 따라가게)
  if (enabled === feature.defaultEnabled) delete all[feature.id];
  else all[feature.id] = enabled;
  store.set(ENABLED, all);
}

/**
 * 기능 목록에 없는 id(없앴거나 기본 화면으로 옮긴 기능, 예: command-palette·command-list)에 예전에 저장한 값을 지운다.
 * 남겨 두면 `모두 기본값으로`가 바꾼 값이 있는 것처럼 눌린다. 지울 것이 없으면 저장하지 않는다
 * @param {Feature[]} features
 */
export function dropRemovedFeatureValues(features) {
  const ids = new Set(features.map((f) => f.id));
  for (const key of [ENABLED, OPTIONS]) {
    const all = read(key);
    const stale = Object.keys(all).filter((id) => !ids.has(id));
    if (!stale.length) continue;
    for (const id of stale) delete all[id];
    store.set(key, all);
  }
}

/** 저장된 값이 그 설정에 쓸 수 있는 값인지 (기능을 고쳐 선택지가 없어졌을 때 등) @param {FeatureOption} opt @param {unknown} v */
function isValid(opt, v) {
  if (opt.type === 'toggle') return typeof v === 'boolean';
  return opt.choices.some((c) => c.value === v);
}

/**
 * 기능의 세부 설정 값. 바꾸지 않았거나 쓸 수 없는 값이면 기본값이다
 * @param {Feature} feature @returns {Record<string, any>}
 */
export function getFeatureOptions(feature) {
  const saved = read(OPTIONS)[feature.id] ?? {};
  /** @type {Record<string, any>} */
  const out = {};
  for (const opt of feature.options ?? []) out[opt.key] = isValid(opt, saved[opt.key]) ? saved[opt.key] : opt.default;
  return out;
}

/** @param {Feature} feature @param {string} key @param {unknown} value */
export function setFeatureOption(feature, key, value) {
  const opt = feature.options?.find((o) => o.key === key);
  if (!opt || !isValid(opt, value)) return;
  const all = read(OPTIONS);
  const mine = { ...(all[feature.id] ?? {}) };
  if (value === opt.default) delete mine[key];
  else mine[key] = value;
  if (Object.keys(mine).length) all[feature.id] = mine;
  else delete all[feature.id];
  store.set(OPTIONS, all);
}

/**
 * 바꾼 값을 지워 기본값으로 돌린다. 기능을 주면 그 기능만, 없으면 모두
 * @param {Feature} [feature]
 */
export function resetFeatureSettings(feature) {
  if (!feature) {
    store.remove(ENABLED);
    store.remove(OPTIONS);
    return;
  }
  for (const key of [ENABLED, OPTIONS]) {
    const all = read(key);
    if (!(feature.id in all)) continue;
    delete all[feature.id];
    store.set(key, all);
  }
}

/**
 * 사용자가 기본값과 다르게 바꾼 값이 있는지. 기능을 주면 그 기능만 본다
 * @param {Feature} [feature]
 */
export function hasCustomSettings(feature) {
  const enabled = read(ENABLED);
  const options = read(OPTIONS);
  if (feature) return feature.id in enabled || feature.id in options;
  return Object.keys(enabled).length > 0 || Object.keys(options).length > 0;
}

/**
 * 켜기/끄기·세부 설정 값이 바뀔 때마다 호출한다. 이 탭에서 바꿨을 때와 다른 탭에서 바꿨을 때 모두 불린다.
 * @param {() => void} fn
 * @param {AbortSignal} signal
 */
export function onSettingsChange(fn, signal) {
  store.onChange(ENABLED, fn, signal);
  store.onChange(OPTIONS, fn, signal);
}
