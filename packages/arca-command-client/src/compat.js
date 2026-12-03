/**
 * 호환 층: 아카커맨드(호스트)와 클라이언트가 서로 누구이고 어느 메시지 프로토콜 버전인지 알리는 메시지와,
 * 클라이언트들이 함께 그리는 안내 배너의 모양.
 *
 * ── 이 파일은 고정 층이다 ──
 * 데이터 층(protocol.js의 TO_HOST·TO_CLIENT, PROTOCOL)은 버전을 올려 바꿀 수 있지만, 이 파일의 이벤트 이름·필드 이름·뜻은
 * 바꾸지도 빼지도 않는다. 필드나 t를 더하는 것만 하고, 모르는 필드·t는 무시한다. 버전이 맞지 않는 상대에게도
 * "버전이 맞지 않는다"는 것이 전해져야 하기 때문이다. 꼭 바꿔야 하면 이벤트 이름을 새로 만든다(옛 이벤트도 함께 보낸다).
 * 다른 파일을 import하지 않는다 (protocol.js가 이것을 다시 내보낸다).
 *
 * arca-command:compat (detail: JSON 문자열)
 * - announce { role, id, name, version, p, client?, ask?, to? }
 *     role: 'host' | 'client'. id: 데이터 층의 h·c와 같은 값. name·version: 스크립트 이름·버전.
 *     p: 데이터 층 프로토콜 버전(하나만). client: arca-command-client 패키지 버전(클라이언트만).
 *     ask: true면 반대 역할이 ask 없이 to: id를 달아 답한다. 뜰 때 ask: true로 보낸다(어느 쪽이 먼저 떠도 맞물린다).
 *     p가 같으면 데이터 층을 열고(클라이언트가 hello), 다르면 열지 않고 양쪽이 안내한다.
 *
 * 안내 배너 (페이지 DOM으로 함께 본다)
 * - 배너 호스트에 NOTICE_HOST_ATTR, 줄은 data-entries: { [스크립트 이름]: { kind, update?, client } } JSON.
 *     kind: 'missing' | 'mismatch' | 'unreachable' (모르는 kind는 일반 줄로 그린다).
 *       unreachable: 아카커맨드가 announce로 답했는데 이어지지 못했다 (옛 판은 모르는 kind로 "연결하지 못함" 줄로 그린다).
 *     client: 그 줄을 넣은 스크립트의 패키지 버전 (없는 줄은 버린다).
 * - 배너 호스트의 NOTICE_OWNER_ATTR: 배너를 그린 스크립트의 패키지 버전. 그보다 높은 판이 줄을 넣으면 그 판이 다시 그린다.
 * - 버튼을 누르면 NOTICE_EVENT를 보낸다. detail: JSON { t: 'never' | 'close' | 'retry' }
 *     retry: [다시 연결]. 기다리는 스크립트가 아카커맨드를 다시 찾는다 (옛 판은 무시한다).
 */

export const COMPAT_EVENT = 'arca-command:compat';
export const NOTICE_EVENT = 'arca-command:notice';
export const NOTICE_HOST_ATTR = 'data-arca-command-notice';
export const NOTICE_OWNER_ATTR = 'data-client';

/** 화면에 쓰는 글자의 최대 길이 */
const MAX_TEXT = 80;

/**
 * @typedef {object} Announce
 * @property {'host' | 'client'} role
 * @property {string} id
 * @property {string} name
 * @property {string} version
 * @property {number} p
 * @property {string} [client]
 * @property {boolean} [ask]
 * @property {string} [to]
 */

/** @param {unknown} v @param {string} [fallback] */
const text = (v, fallback = '') => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : fallback);

/**
 * 받은 announce의 모양을 확인한다 (페이지 스크립트도 같은 이벤트를 보낼 수 있다). 틀리면 null
 * @param {any} msg @returns {Announce | null}
 */
export function readAnnounce(msg) {
  if (!msg || typeof msg !== 'object' || msg.t !== 'announce') return null;
  if (msg.role !== 'host' && msg.role !== 'client') return null;
  if (typeof msg.id !== 'string' || !msg.id) return null;
  if (typeof msg.p !== 'number' || !Number.isInteger(msg.p)) return null;
  return {
    role: msg.role,
    id: msg.id,
    name: text(msg.name, msg.id.slice(0, MAX_TEXT)),
    version: text(msg.version),
    p: msg.p,
    client: typeof msg.client === 'string' ? msg.client.slice(0, MAX_TEXT) : undefined,
    ask: msg.ask === true,
    to: typeof msg.to === 'string' ? msg.to : undefined,
  };
}

/** announce를 보낸다 @param {Omit<Announce, 'to'> & { to?: string }} a */
export function sendAnnounce(a) {
  window.dispatchEvent(new CustomEvent(COMPAT_EVENT, { detail: JSON.stringify({ t: 'announce', ...a }) }));
}

/**
 * announce를 받는다 (모양이 맞는 것만)
 * @param {(a: Announce) => void} fn @param {AbortSignal} [signal]
 */
export function listenAnnounce(fn, signal) {
  window.addEventListener(
    COMPAT_EVENT,
    (e) => {
      const detail = /** @type {CustomEvent} */ (e).detail;
      if (typeof detail !== 'string') return;
      let msg;
      try {
        msg = JSON.parse(detail);
      } catch {
        return;
      }
      const a = readAnnounce(msg);
      if (a) fn(a);
    },
    { signal },
  );
}

/** @typedef {{ kind: string, update?: string, client: string }} NoticeEntry */

/**
 * 배너의 data-entries 값을 읽는다. 모양이 틀린 줄(client 없음 등)은 버린다
 * @param {string | null} raw @returns {Record<string, NoticeEntry>}
 */
export function readNoticeEntries(raw) {
  let v;
  try {
    v = JSON.parse(raw || '{}');
  } catch {
    return {};
  }
  /** @type {Record<string, NoticeEntry>} */
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [name, e] of Object.entries(v)) {
    if (!e || typeof e !== 'object' || typeof e.kind !== 'string' || typeof e.client !== 'string') continue;
    out[name.slice(0, MAX_TEXT)] = { kind: e.kind, update: typeof e.update === 'string' ? e.update.slice(0, MAX_TEXT) : undefined, client: e.client };
  }
  return out;
}
