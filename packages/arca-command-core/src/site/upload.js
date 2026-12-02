import { unsafeWindow } from '$';
import { getEditor } from './editor.js';

/**
 * 글쓰기 에디터(Froala)로 이미지 업로드. 다른 스크립트(이미지 자르기 /cut·대화문 /d)가 아카커맨드의 upload로 호출한다(host.js).
 * 에디터의 이미지 업로드(`editor.image.upload`)는 진행 상태를 함수 밖 변수 하나에 두어 한 번에 한 장만 되므로 직접 보낸다.
 * 올린 이미지 주소(link)는 조회 키(expires·key)가 붙어 있고 키는 30분쯤 지나면 만료되므로, 받은 주소는 바로 본문에 넣고 따로 저장하지 않는다.
 */

/** 동시에 보낼 업로드 요청 수 */
const MAX_PARALLEL = 5;


/**
 * 이미지 여러 장을 동시에 올리고, 끝난 순서가 아니라 files 순서대로 응답을 돌려준다.
 * 주소·필드 이름·토큰·헤더는 에디터 설정(`imageUploadURL`·`imageUploadParam`·`imageUploadParams`·`requestHeaders`)을 그대로 읽어
 * 에디터가 보내는 요청과 같게 만든다. 응답도 에디터처럼 `{ link, … }` JSON으로 본다.
 * 한 장이라도 실패하면 나머지 요청을 멈추고 오류를 낸다.
 *
 * @param {File[]} files
 * @param {object} opts
 * @param {(done: number) => void} [opts.onProgress] 한 장이 끝날 때마다 (끝난 장수)
 * @param {AbortSignal} opts.signal
 * @returns {Promise<Record<string, string>[]>} 장마다 서버 응답 (link와 그 밖의 값)
 */
export async function uploadAll(files, { onProgress, signal }) {
  const editor = getEditor();
  const o = editor.opts;
  // 페이지 쪽 객체는 여기서 문자열로 옮겨 둔다 (Firefox 샌드박스 경계)
  const url = String(o.imageUploadURL);
  const field = String(o.imageUploadParam || 'file');
  const params = copyStrings(o.imageUploadParams);
  const headers = copyStrings(o.requestHeaders);
  const credentials = o.requestWithCredentials ? 'include' : 'same-origin';

  const ctrl = new AbortController();
  const stop = () => ctrl.abort();
  signal.addEventListener('abort', stop, { once: true });

  /** @type {Record<string, string>[]} */
  const results = new Array(files.length);
  let next = 0;
  let done = 0;

  /** @param {File} file @param {number} i */
  async function uploadOne(file, i) {
    const body = new FormData();
    for (const [k, v] of Object.entries(params)) body.append(k, v);
    body.append(field, file, file.name);
    let res;
    try {
      // 페이지의 fetch로 보낸다: 사이트가 보내는 요청과 같은 출처·쿠키로 나가게
      res = await /** @type {any} */ (unsafeWindow).fetch(url, { method: 'POST', body, headers, credentials, signal: ctrl.signal });
    } catch (e) {
      if (ctrl.signal.aborted) throw e;
      throw new Error(`${i + 1}번째 이미지를 올리지 못했습니다 (네트워크 오류)`, { cause: e });
    }
    const text = String(await res.text());
    if (!res.ok) throw new Error(`${i + 1}번째 이미지를 올리지 못했습니다 (HTTP ${res.status})`);
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      // 아래에서 실패로 본다
    }
    if (typeof data?.link !== 'string' || !data.link) {
      throw new Error(`${i + 1}번째 이미지를 올리지 못했습니다 (${data?.error ?? '응답을 읽지 못함'})`);
    }
    return copyStrings(data);
  }

  const worker = async () => {
    while (next < files.length && !ctrl.signal.aborted) {
      const i = next++;
      results[i] = await uploadOne(files[i], i);
      done++;
      if (!ctrl.signal.aborted) onProgress?.(done);
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL, files.length) }, worker));
  } catch (e) {
    ctrl.abort(); // 실패한 장이 있으면 남은 요청도 멈춘다
    throw e;
  } finally {
    signal.removeEventListener('abort', stop);
  }
  return results;
}

/** 페이지 쪽 객체의 값을 이쪽 문자열 객체로 옮긴다 (문자열·숫자만) */
function copyStrings(obj) {
  /** @type {Record<string, string>} */
  const out = {};
  if (!obj || typeof obj !== 'object') return out;
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (typeof v === 'string' || typeof v === 'number') out[k] = String(v);
  }
  return out;
}
