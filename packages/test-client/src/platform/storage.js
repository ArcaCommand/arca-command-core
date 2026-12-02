import { GM_getValue, GM_setValue, GM_deleteValue, GM_addValueChangeListener, GM_removeValueChangeListener } from '$';

/**
 * 기능별 저장소. 키는 `<namespace>:<key>` 형태로 저장해 기능끼리 겹치지 않게 한다.
 * namespace에는 기능 id를 쓴다.
 * @param {string} namespace
 */
export function createStore(namespace) {
  const k = (key) => `${namespace}:${key}`;
  return {
    /** @template T @param {string} key @param {T} [fallback] @returns {T} */
    get: (key, fallback) => GM_getValue(k(key), fallback),
    set: (key, value) => GM_setValue(k(key), value),
    remove: (key) => GM_deleteValue(k(key)),
    /**
     * 값이 바뀔 때마다 호출한다 (이 탭·다른 탭 모두). signal이 abort되면 뗀다
     * @param {string} key
     * @param {(value: unknown, remote: boolean) => void} fn
     * @param {AbortSignal} signal
     */
    onChange(key, fn, signal) {
      if (signal.aborted) return;
      const id = GM_addValueChangeListener(k(key), (_name, _old, value, remote) => fn(value, remote));
      signal.addEventListener('abort', () => GM_removeValueChangeListener(id), { once: true });
    },
  };
}
