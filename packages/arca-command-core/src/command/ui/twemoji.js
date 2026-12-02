import { error } from '../../platform/log.js';
import { httpGet } from '../../platform/http.js';
import { createLocalCache } from '../../platform/local-cache.js';

/**
 * 글자 크기(1em)를 따르는 이모지 이미지(twemoji).
 *
 * 이모지는 twemoji 이미지로 그린다. Windows 기본 글꼴(Segoe UI Emoji)은 새 이모지·조합 이모지를 못 그리기 때문이다.
 *
 * 사이트의 CSP(예: arca.live의 img-src 'self')가 외부 이미지를 막을 수 있으므로 <img>를 쓰지 않는다.
 * SVG를 GM_xmlhttpRequest로 받아 인라인 <svg>로 넣는다(인라인 SVG는 img-src 검사를 받지 않는다).
 *
 * 받은 SVG는 사이트의 localStorage(platform/local-cache.js)에 남겨 다음부터는 네트워크 없이 그린다.
 */

const TWEMOJI_VERSION = '17.0.2';
const TWEMOJI_BASE = `https://cdn.jsdelivr.net/gh/jdecked/twemoji@${TWEMOJI_VERSION}/assets/svg/`;
const REQUEST_TIMEOUT_MS = 10000;

/** 키: `<버전>/<코드>`. 키에 버전을 넣어, 버전을 올리면 새 이미지(새로 생긴 이모지 포함)를 다시 받게 한다. */
const local = createLocalCache('twemoji');
const CURRENT_PREFIX = `${TWEMOJI_VERSION}/`;

/** 코드 → SVG 요소(없는 이모지는 null). 받는 중이면 Promise @type {Map<string, SVGElement | null | Promise<SVGElement | null>>} */
const cache = new Map();

/** 저장해 둔 SVG. ''는 twemoji에 없는 글자. 없거나 저장소를 못 쓰면(차단·사생활 모드) null */
const readSaved = (code) => local.get(CURRENT_PREFIX + code);

let prunedOld = false;

/** SVG를 저장한다. 용량 초과 등으로 실패하면 저장하지 않고 넘어간다(다음에 다시 받는다) */
function save(code, markup) {
  if (!prunedOld) {
    prunedOld = true;
    // 다른 버전의 이미지는 지운다 (버전을 올린 뒤 남은 것)
    local.prune((key) => key.startsWith(CURRENT_PREFIX));
  }
  local.set(CURRENT_PREFIX + code, markup);
}

const hex = (text) => Array.from(text, (c) => c.codePointAt(0).toString(16)).join('-');

/**
 * twemoji 파일 이름 후보. 기본 규칙은 코드포인트 16진수를 '-'로 잇고, ZWJ가 없으면 변형 선택자(FE0F)를 빼는 것이다.
 * ZWJ 조합 중에도 FE0F를 뺀 이름만 있는 것(눈+말풍선 → 1f441-200d-1f5e8)이 있어 그 이름을 다음 후보로 둔다.
 */
function twemojiCodes(emoji) {
  const stripped = hex(emoji.replace(/\ufe0f/g, ''));
  if (!emoji.includes('\u200d')) return [stripped];
  const full = hex(emoji);
  return full === stripped ? [full] : [full, stripped];
}

/** 받은 SVG 글자를 요소로 바꾼다. 스크립트·이벤트 속성·외부 링크는 지운다. 올바르지 않으면 null */
function parseSvg(markup) {
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.localName !== 'svg' || doc.querySelector('parsererror')) return null;
  svg.querySelectorAll('script, foreignObject').forEach((n) => n.remove());
  for (const node of [svg, ...svg.querySelectorAll('*')]) {
    for (const { name, value } of [...node.attributes]) {
      if (/^on/i.test(name) || (/href$/i.test(name) && !value.startsWith('#'))) node.removeAttribute(name);
    }
  }
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  return /** @type {SVGElement} */ (document.importNode(svg, true));
}

/** @param {string} code @returns {Promise<string | null>} SVG 글자. twemoji에 없는 이름이면 null */
async function fetchSvg(code) {
  const res = await httpGet(`${TWEMOJI_BASE}${code}.svg`, { timeout: REQUEST_TIMEOUT_MS });
  if (res.status === 200) return res.responseText;
  if (res.status === 404) return null;
  throw new Error(`HTTP ${res.status}`);
}

/** 이름 후보를 차례로 받아 처음 있는 것을 돌려준다. 모두 없으면 null @param {string[]} codes */
async function fetchFirst(codes) {
  for (const code of codes) {
    const markup = await fetchSvg(code);
    if (markup) return markup;
  }
  return null;
}

/** @param {string} emoji @returns {SVGElement | null | Promise<SVGElement | null>} */
function loadSvg(emoji) {
  const codes = twemojiCodes(emoji);
  const code = codes[0];
  if (cache.has(code)) return cache.get(code);
  const saved = readSaved(code);
  if (saved !== null) {
    const svg = saved ? parseSvg(saved) : null;
    cache.set(code, svg);
    return svg;
  }
  const request = fetchFirst(codes).then(
    (markup) => {
      const svg = markup ? parseSvg(markup) : null;
      save(code, svg ? markup : '');
      cache.set(code, svg);
      return svg;
    },
    (e) => {
      // 네트워크 오류는 저장하지 않고 다음에 다시 받는다. 그동안은 글자로 둔다
      cache.delete(code);
      error(`twemoji를 받지 못했다: ${emoji}`, e);
      return null;
    },
  );
  cache.set(code, request);
  return request;
}

/**
 * 이모지 한 글자(보이는 글자 하나)를 그린 span. 이미지를 받기 전·받지 못한 경우에는 글자 그대로 둔다.
 * 이미지 크기는 글자 크기(1em)를 따른다 (.twemoji 스타일은 쓰는 쪽 CSS에 둔다).
 * @param {string} emoji
 */
export function twemoji(emoji) {
  const span = document.createElement('span');
  span.className = 'twemoji';
  span.textContent = emoji;
  const show = (svg) => {
    if (svg) span.replaceChildren(svg.cloneNode(true));
  };
  const svg = emoji.trim() ? loadSvg(emoji) : null;
  if (svg instanceof Promise) svg.then(show);
  else show(svg);
  return span;
}
