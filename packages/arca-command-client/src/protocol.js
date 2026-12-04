/**
 * 아카커맨드(호스트)와 명령어를 등록하는 스크립트(클라이언트) 사이의 메시지 프로토콜.
 * 호스트(command/bridge.js)와 클라이언트(command-client/index.js)가 함께 쓴다. 이 폴더 밖은 import하지 않는다.
 *
 * 스크립트는 저마다 샌드박스에서 돌아 함수·객체를 넘길 수 없다. 그래서 window의 CustomEvent로 주고받고,
 * detail에는 JSON 문자열만 싣는다(Firefox는 다른 샌드박스가 만든 객체를 읽지 못한다).
 * dispatchEvent는 동기라서, 받는 쪽 핸들러가 동기면 보낸 쪽이 돌아오기 전에 처리가 끝난다.
 *
 * 서로 누구이고 프로토콜 버전이 맞는지는 호환 층(compat.js의 announce)에서 먼저 알아낸다. 버전이 같은 상대와만 아래 데이터 층을 연다.
 *
 * 클라이언트 → 호스트 (TO_HOST), c: 클라이언트 id
 * - hello { info, settings }               버전이 같은 호스트의 announce를 받았을 때 (새 호스트면 다시)
 *                                          settings: { common: 함수를 뺀 공통 설정 섹션, commonState: { [섹션]: { values, custom } } }
 * - bye                                    정리될 때
 * - command { k, def, state } / uncommand { k } / refresh { k }   명령어 등록
 *                                          def: 함수를 뺀 CommandData (설정의 options·actions 포함), state: { enabled, values, custom }
 * - openSettings { id? }                   설정 화면 열기 (id: 이 스크립트의 info.id)
 * - call { n, m, a } / cancel { n }        호스트 서비스 호출 (toast·upload 등). 응답은 reply
 * - reply { n, ok, v?, e? }                호스트가 호출한 것(call)의 응답
 * 라이브러리 (호스트의 services에 'provide'가 있을 때만 보낸다):
 * - provide { k, name, version, description? } / unprovide { k }   서비스 제공 (name: `<스크립트 id>/<서비스>`)
 * - use { k, name, version? } / unuse { k }                       서비스를 쓸 수 있는지 구독 (version: 필요한 버전)
 * - invoke { n, name, method, a }          서비스 호출 (a: 인자 배열). 응답은 reply, 취소는 cancel { n }
 *
 * 호스트 → 클라이언트 (TO_CLIENT), h: 호스트 id, to: 받을 클라이언트 (없으면 모두)
 * - ready { info }                         hello에 답한다 (to: 그 클라이언트). info: { page, dark, hostAttribute, services }
 *                                          services: 호스트 서비스 이름 (없으면 옛 호스트: 모두 있는 것으로 본다)
 * - theme { dark }                         사이트 테마가 바뀌었다
 * - bye                                    호스트가 정리될 때
 * - call { n, m, k, a }                    클라이언트가 등록한 것의 콜백 호출 (suggest·enter·pick·run·picture)
 *                                          설정 화면 (응답 v: { value?, state }):
 *                                            명령어(k): setting.enable { enabled } · setting.option { key, value } · setting.reset · setting.action { key }
 *                                            공통 설정(k 없음): common.option { section, key, value } · common.reset { section? } · common.action { section, key }
 *                                            스크립트 전체(k 없음): script.reset → v: { commands: { [k]: state }, common: commonState }
 * - reply { n, ok, v?, e? } / progress { n, v }   클라이언트가 호출한 것(call)의 응답·진행 상황
 * 라이브러리:
 * - service { k, state }                   use로 받아 보는 서비스의 상태 (ServiceState). 바뀔 때마다
 * - unprovided { k, e }                    provide를 받지 않았다 (이름이 스크립트 id와 맞지 않음·다른 스크립트가 먼저 등록함 등)
 * - call { n, m: 'provide', k, a: { method, args, from } }   제공한 서비스를 호출한다 (from: 호출한 스크립트 { id, name }). 응답은 reply
 * - cancel { n }                           호출한 쪽이 취소했거나 시간이 넘었다 (제공 쪽 ctx.signal을 abort)
 *
 * 라이브러리 메시지는 호스트를 거친다: 쓰는 쪽 invoke → 호스트가 제공 쪽에 call → 제공 쪽 reply → 호스트가 쓰는 쪽에 reply.
 * 클라이언트끼리 바로 주고받지 않는다(손잡기·소유권·안내를 호스트 한 곳에서 맡는다).
 */

/** 데이터 층 프로토콜 버전. 메시지 모양을 하위 호환되지 않게 바꾸면 올린다 (호환 층의 announce로 알린다) */
export const PROTOCOL = 1;

export * from './compat.js';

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

/** 이미지 등 파일을 메시지에 싣는다 @param {Blob} blob @returns {Promise<WireFile>} */
export async function toWire(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  // 한 번에 String.fromCharCode에 넘기면 큰 이미지에서 호출 스택이 넘친다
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

/**
 * 서비스 상태 (호스트가 service 메시지로 알린다)
 * - ready: 쓸 수 있다
 * - missing: 제공하는 스크립트가 없다 (늦게 뜰 수 있다)
 * - version: 제공하는 스크립트는 있지만 버전이 필요한 것보다 낮거나 major가 다르다
 * @typedef {{ status: 'ready' | 'missing' | 'version', version?: string, provider?: { id: string, name: string, version: string } }} ServiceState
 */

/** 라이브러리 기능의 호스트 서비스 이름 (ready의 services에 있으면 provide·use를 쓸 수 있다) */
export const LIBRARY_SERVICE = 'provide';

/** 입력 변환의 호스트 서비스 이름 (ready의 services에 있으면 registerTransform을 쓸 수 있다) */
export const TRANSFORM_SERVICE = 'transform';

/** 입력 변환의 exit 결과·문맥의 block을 아는지 (ready의 services에 있으면 쓸 수 있다. 없으면 엔진이 exit 결과를 버린다) */
export const TRANSFORM_EXIT_SERVICE = 'transformExit';

/**
 * 입력 변환의 지우기(deletes 표시·문맥의 inputType·inline)와 unwrap 결과를 아는지 (ready의 services에 있으면 쓸 수 있다).
 * 모르는 옛 엔진은 deletes를 무시해 지우기에서 부르지 않는다
 */
export const TRANSFORM_UNWRAP_SERVICE = 'transformUnwrap';

/** 서비스 이름 `<스크립트 id>/<서비스>` (글자·숫자·`.`·`_`·`-`) */
const SERVICE_NAME = /^([\w.-]+)\/([\w.-]+)$/;

/** 서비스 이름에서 스크립트 id. 모양이 틀리면 null @param {unknown} name */
export function serviceScript(name) {
  const m = typeof name === 'string' ? SERVICE_NAME.exec(name) : null;
  return m ? m[1] : null;
}

/**
 * 버전 글자를 [major, minor, patch]로. 정수 2는 2.0.0, '1.2'는 1.2.0. 모양이 틀리면 null
 * @param {unknown} v @returns {[number, number, number] | null}
 */
export function parseVersion(v) {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 ? [v, 0, 0] : null;
  if (typeof v !== 'string') return null;
  const m = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
}

/** 버전을 보일 글자로 (정수 2 → '2.0.0') @param {unknown} v */
export function versionText(v) {
  const p = parseVersion(v);
  return p ? p.join('.') : '';
}

/**
 * 가진 버전이 필요한 버전을 채우는지 (npm의 caret 규칙: ^want).
 * major가 같고 want 이상이어야 한다. 0.x는 minor까지 같아야 한다. want가 없으면 늘 채운다
 * @param {unknown} have @param {unknown} [want]
 */
export function satisfies(have, want) {
  if (want == null || want === '') return true;
  const h = parseVersion(have);
  const w = parseVersion(want);
  if (!h || !w) return false;
  if (h[0] !== w[0]) return false;
  if (w[0] === 0 && h[1] !== w[1]) return false;
  for (let i = 0; i < 3; i++) if (h[i] !== w[i]) return h[i] > w[i];
  return true;
}
