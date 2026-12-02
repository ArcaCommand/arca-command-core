/**
 * 페이지에 붙인 화면의 호스트에 다는 속성 (공개 프로토콜). 엔진의 화면과, 아카커맨드에 이어진 스크립트의 화면이 단다
 * (스크립트는 command-client의 hostAttribute로 받는다). 단 요소는 열려 있는 동안 사이트 테마를 따라간다(followSiteTheme)
 */
export const HOST_ATTRIBUTE = 'data-arca-command';
const HOST_SELECTOR = `[${HOST_ATTRIBUTE}]`;

/**
 * 사이트가 어두운 테마인지 (팝업 색을 맞출 때 쓴다).
 * 아카라이브는 표시 설정(자동·밝게·어둡게)에 따라 <html>에 theme-dark·theme-light를 단다(자동이면 OS 설정을 따라 단다).
 * 둘 다 없으면(설정이 적용되기 전 등) 페이지 배경색의 밝기로 판별한다.
 */
export function isDarkPage() {
  const cls = document.documentElement.classList;
  if (cls.contains('theme-light')) return false;
  if (cls.contains('theme-dark')) return true;
  for (const node of [document.body, document.documentElement]) {
    if (!node) continue;
    const m = getComputedStyle(node).backgroundColor.match(/\d+(\.\d+)?/g);
    if (!m || (m.length === 4 && Number(m[3]) === 0)) continue;
    const [r, g, b] = m.map(Number);
    return 0.299 * r + 0.587 * g + 0.114 * b < 128;
  }
  return false;
}

/** 페이지에 붙은 섀도 호스트의 data-theme을 지금 사이트 테마로 맞춘다 @param {string} theme */
function applyTheme(theme) {
  for (const host of document.querySelectorAll(HOST_SELECTOR)) {
    if (host instanceof HTMLElement && host.dataset.theme !== theme) host.dataset.theme = theme;
  }
}

/**
 * 화면이 열려 있는 동안 사이트 테마가 바뀌면(사이트 표시 설정, 자동일 때 OS 설정) 열린 화면의 색도 바로 바꾼다.
 * 화면은 열 때 스스로 data-theme을 정하고, 이 감시는 그 뒤의 변경만 맡는다. 아카커맨드(host.js)가 한 번 호출한다.
 * @param {AbortSignal} signal
 * @param {() => void} [onChange] 테마가 바뀌면 (다른 스크립트에 알린다)
 */
export function followSiteTheme(signal, onChange) {
  let frame = 0;
  let last = isDarkPage() ? 'dark' : 'light';
  // 사이트가 클래스를 지웠다 다는 사이에 두 번 바뀌지 않게 다음 프레임에 한 번만 맞춘다
  const schedule = () => {
    if (frame || signal.aborted) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const theme = isDarkPage() ? 'dark' : 'light';
      applyTheme(theme);
      if (theme !== last) {
        last = theme;
        onChange?.();
      }
    });
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
  if (document.body) observer.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', schedule, { signal });
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    },
    { once: true },
  );
}
