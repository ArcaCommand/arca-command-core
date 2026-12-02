import { GM_xmlhttpRequest } from '$';

/**
 * GM_xmlhttpRequest를 Promise로 감싼다. twemoji(command/ui/twemoji.js)와 새 버전 확인(host.js)이 쓴다.
 * arca.live의 CSP·교차 출처 제한을 받지 않고 받기 위해 fetch 대신 쓴다. 받는 곳은 userscript.meta.js의 connect에 있어야 한다.
 *
 * 응답이 오면 상태 코드와 상관없이 응답을 넘긴다(200이 아닌 경우를 어떻게 다룰지는 호출하는 쪽이 정한다).
 * 네트워크 오류·시간 초과면 던진다.
 *
 * @param {string} url
 * @param {object} [opts]
 * @param {number} [opts.timeout] 시간 초과(ms)
 * @param {'text' | 'blob'} [opts.responseType] blob이면 res.response가 Blob이다
 * @returns {Promise<{ status: number, finalUrl: string, responseText: string, response: any }>}
 */
export function httpGet(url, { timeout = 15000, responseType } = {}) {
  return new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method: 'GET',
      url,
      timeout,
      ...(responseType && responseType !== 'text' ? { responseType } : {}),
      onload: (res) => resolve(res),
      onerror: (res) => reject(new Error(`네트워크 오류${res && res.error ? `: ${res.error}` : ''}`)),
      ontimeout: () => reject(new Error('시간 초과')),
    });
  });
}
