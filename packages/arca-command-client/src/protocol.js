/**
 * 아카커맨드(호스트)와 명령어를 등록하는 스크립트(클라이언트) 사이의 메시지 규약.
 * 호스트(command/bridge.js)와 클라이언트(command-client/index.js)가 함께 쓴다. 이 폴더 밖은 import하지 않는다.
 *
 * 스크립트는 저마다 샌드박스에서 돌아 함수·객체를 넘길 수 없다. 그래서 window의 CustomEvent로 주고받고,
 * detail에는 JSON 문자열만 싣는다(Firefox는 다른 샌드박스가 만든 객체를 읽지 못한다).
 * dispatchEvent는 동기라서, 받는 쪽 처리기가 동기면 보낸 쪽이 돌아오기 전에 처리가 끝난다.
 *
 * 클라이언트 → 호스트 (TO_HOST), c: 클라이언트 id
 * - hello { info, p }                      처음 뜰 때·새 호스트를 만났을 때
 * - bye                                    정리될 때
 * - command { k, def } / uncommand { k } / refresh { k }      명령어 등록 (def는 함수를 뺀 CommandData)
 * - settings { k, script, state } / unsettings { k } / state { k, state }  설정 탭 등록, 값이 바뀌었음
 * - openSettings { id? }                   설정 화면 열기 (id: 열 탭. 이 스크립트가 등록한 설정 탭의 id)
 * - call { n, m, a } / cancel { n }        호스트 기능 부르기 (toast·upload 등). 응답은 reply
 * - reply { n, ok, v?, e? }                호스트가 부른 것(call)의 응답
 *
 * 호스트 → 클라이언트 (TO_CLIENT), h: 호스트 id, to: 받을 클라이언트 (없으면 모두)
 * - ready { p, info }                      뜰 때 모두에게, hello에는 그 클라이언트에게. info: { page, dark, hostAttribute, services }
 *                                          services: 호스트 기능 이름 (없으면 옛 호스트: 모두 있는 것으로 본다)
 *                                          p가 다르면 클라이언트는 잇지 않고, hello를 보내 호스트도 안내하게 한다
 * - theme { dark }                         사이트 테마가 바뀌었다
 * - bye                                    호스트가 정리될 때
 * - call { n, m, k, a }                    클라이언트가 등록한 것의 콜백 부르기 (suggest·enter·pick·run·picture·settings.*)
 * - reply { n, ok, v?, e? } / progress { n, v }   클라이언트가 부른 것(call)의 응답·진행 상황
 */

/** 규약 버전. 메시지 모양을 하위 호환되지 않게 바꾸면 올린다 */
export const PROTOCOL = 1;

export const TO_HOST = 'arca-command:host';
export const TO_CLIENT = 'arca-command:client';

/** 페이지 종류 (호스트가 ready의 info.page.type으로 준다) */
export const PAGE = Object.freeze({
  LIST: 'list',
  ARTICLE: 'article',
  WRITE: 'write',
  EDIT: 'edit',
  OTHER: 'other',
});

/**
 * @param {string} type TO_HOST | TO_CLIENT
 * @param {Record<string, unknown>} msg
 */
export function send(type, msg) {
  window.dispatchEvent(new CustomEvent(type, { detail: JSON.stringify(msg) }));
}

/**
 * @param {string} type TO_HOST | TO_CLIENT
 * @param {(msg: any) => void} fn
 * @param {AbortSignal} [signal]
 */
export function listen(type, fn, signal) {
  window.addEventListener(
    type,
    (e) => {
      const detail = /** @type {CustomEvent} */ (e).detail;
      if (typeof detail !== 'string') return;
      let msg;
      try {
        msg = JSON.parse(detail);
      } catch {
        return;
      }
      if (msg && typeof msg === 'object' && typeof msg.t === 'string') fn(msg);
    },
    { signal },
  );
}

/** 오류를 메시지에 실을 글자로 @param {unknown} e */
export const errorText = (e) => (e instanceof Error ? e.message : String(e));

/** 그림 등 파일을 메시지에 싣는다 @param {Blob} blob @returns {Promise<WireFile>} */
export async function toWire(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  // 한 번에 String.fromCharCode에 넘기면 큰 그림에서 호출 스택이 넘친다
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { name: blob instanceof File ? blob.name : '', type: blob.type, data: btoa(bin) };
}

/** @param {WireFile} w @returns {File} */
export function fromWire(w) {
  const bin = atob(w.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], w.name || 'file', { type: w.type });
}

/** @typedef {{ name: string, type: string, data: string }} WireFile  data: base64 */
