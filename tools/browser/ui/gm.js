// UI 하네스용 `$`(GM API). 값은 유닛 테스트의 가짜 모듈(메모리)을 그대로 쓰고,
// GM_xmlhttpRequest만 네트워크에 나가지 않고 바로 답한다: twemoji는 원 하나짜리 SVG, 그 밖은 404.
export * from '../../test/gm.js';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><circle cx="18" cy="18" r="16" fill="#f4900c"/></svg>';

/** @param {{ url: string, onload?: (res: any) => void }} req */
export function GM_xmlhttpRequest(req) {
  const ok = /twemoji/.test(req.url) && req.url.endsWith('.svg');
  const res = { status: ok ? 200 : 404, finalUrl: req.url, responseText: ok ? SVG : '', response: ok ? SVG : '' };
  setTimeout(() => req.onload?.(res), 0);
  return { abort() {} };
}
