/**
 * arca.live의 localStorage에 둘 캐시 (twemoji command/ui/twemoji.js).
 *
 * GM 저장소(platform/storage.js)에 두지 않는 까닭: Tampermonkey는 스크립트를 넣을 때마다 GM 값을 모두 읽어 오므로,
 * 이미지를 쓰지 않는 페이지에서도 이미지 수백 KB를 읽게 된다. localStorage는 처음 접근할 때만 읽고, 동기라 깜빡임 없이 그린다.
 *
 * 사이트 키와 겹치지 않게 키 앞에 `ArcaCommand:<namespace>:`를 붙인다.
 * 저장소를 못 쓰거나(차단·사생활 모드) 용량이 넘쳐도 던지지 않는다. 캐시라 저장하지 못해도 그리는 데는 지장 없기 때문이다.
 *
 * @param {string} namespace
 */
export function createLocalCache(namespace) {
  const prefix = `ArcaCommand:${namespace}:`;
  return {
    /** @param {string} key @returns {string | null} 없거나 저장소를 못 쓰면 null */
    get(key) {
      try {
        return localStorage.getItem(prefix + key);
      } catch {
        return null;
      }
    },
    /** @param {string} key @param {string} value @returns {boolean} 저장했는지 */
    set(key, value) {
      try {
        localStorage.setItem(prefix + key, value);
        return true;
      } catch {
        return false;
      }
    },
    /** @param {string} key */
    remove(key) {
      try {
        localStorage.removeItem(prefix + key);
      } catch {
        // 지우지 못해도 넘어간다
      }
    },
    /**
     * 이 namespace의 키 중 keep이 거짓인 것을 지운다 (버전이 바뀐 옛 캐시 정리 등)
     * @param {(key: string) => boolean} keep 접두어를 뺀 키
     */
    prune(keep) {
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const key = localStorage.key(i);
          if (key?.startsWith(prefix) && !keep(key.slice(prefix.length))) localStorage.removeItem(key);
        }
      } catch {
        // 정리하지 못해도 넘어간다
      }
    },
  };
}
