// 페이지 로드 없는 UI 테스트(tools/browser/ui-check.mjs)의 하네스. 아카라이브·Tampermonkey 없이 빈 페이지에 엔진 화면을 띄운다.
// 판단·키 흐름은 유닛 테스트가 보고, 이 페이지는 실제 브라우저의 레이아웃·CSS·Shadow DOM·키 격리를 보려고 둔다.
// `$`(GM API)는 tools/browser/ui/gm.js로, 빌드 상수는 디버그 빌드 값으로 ui-check.mjs의 Vite 서버가 바꾼다.
import { configure } from '../../../packages/arca-command-core/src/command/config.js';
import { watchTypedSlash } from '../../../packages/arca-command-core/src/command/field/typed-slash.js';
import { setupFieldCommands } from '../../../packages/arca-command-core/src/command/field/index.js';
import { setupCommandPalette } from '../../../packages/arca-command-core/src/command/palette/index.js';
import { setupSettings, registerSettings, setConnections, openSettings } from '../../../packages/arca-command-core/src/command/settings/index.js';
import { registerCommand } from '../../../packages/arca-command-core/src/command/registry.js';
import { followSiteTheme, isDarkPage, HOST_ATTRIBUTE } from '../../../packages/arca-command-core/src/site/theme.js';
import { showToast } from '../../../packages/arca-command-core/src/ui/toast.js';

const ac = new AbortController();
const { signal } = ac;

configure({
  richFields: ['.editor'],
  plainFields: ['textarea.reply'],
  isDark: isDarkPage,
  hostAttribute: HOST_ATTRIBUTE,
  about: { name: '아카커맨드', version: '0.0.0-ui', debug: true },
});
watchTypedSlash(signal);
setupCommandPalette(signal);
setupSettings(signal);
setupFieldCommands(signal);
setConnections(() => []);
followSiteTheme(signal);

const FRUITS = [
  { id: 'apple', label: '사과', detail: 'apple', glyph: '🍎', group: '빨강' },
  { id: 'strawberry', label: '딸기', detail: 'strawberry', glyph: '🍓', group: '빨강' },
  { id: 'cherry', label: '체리', detail: 'cherry', glyph: '🍒', group: '빨강' },
  { id: 'tomato', label: '토마토', detail: 'tomato', glyph: '🍅', group: '빨강' },
  { id: 'banana', label: '바나나', detail: 'banana', glyph: '🍌', group: '노랑' },
  { id: 'lemon', label: '레몬', detail: 'lemon', glyph: '🍋', group: '노랑' },
  { id: 'corn', label: '옥수수', detail: 'corn', glyph: '🌽', group: '노랑' },
  { id: 'pineapple', label: '파인애플', detail: 'pineapple', glyph: '🍍', group: '노랑' },
];
const candidate = (f) => ({ label: f.label, detail: f.detail, glyph: f.glyph, picture: `fruit:${f.id}`, value: f.id });
const search = (q) => FRUITS.filter((f) => f.label.includes(q) || f.detail.includes(q)).map(candidate);

/** 후보 이미지: 색 칸 하나를 PNG로 @param {string} key */
async function picture(key) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.fillStyle = FRUITS.find((f) => `fruit:${f.id}` === key)?.group === '노랑' ? '#e6c300' : '#d33';
  g.fillRect(0, 0, 32, 32);
  return new Promise((r) => c.toBlob(r, 'image/png'));
}

registerCommand(
  {
    name: 'tlist',
    places: ['body', 'comment', 'palette'],
    description: '과일 목록 (UI 테스트)',
    glyph: '📋',
    args: { label: '검색어', type: '과일 이름' },
    suggest: ({ args }) => search(args),
    pick: (choice) => ({ write: { html: `<b data-test="tlist">${choice.label}</b>&nbsp;`, text: `${choice.label} ` } }),
    run: ({ choice }) => showToast(`tlist: ${choice?.label ?? ''}`),
  },
  signal,
);
registerCommand(
  {
    name: 'tgrid',
    places: ['body', 'comment'],
    description: '과일 그리드 (UI 테스트)',
    glyph: '🔳',
    optionalArgs: true,
    enter: 'grid',
    list: { title: '과일 그리드', placeholder: '과일 검색' },
    suggest: ({ args, view }) => {
      if (view === 'grid' && !args.trim()) {
        const groups = [...new Set(FRUITS.map((f) => f.group))];
        return { groups: groups.map((name) => ({ name, candidates: FRUITS.filter((f) => f.group === name).map(candidate) })) };
      }
      return search(args);
    },
    pick: (choice) => ({ write: choice.label }),
    picture,
  },
  signal,
);
for (const name of ['thost', 'tpanel', 'tother']) {
  registerCommand({ name, places: ['palette'], description: `${name} (UI 테스트)`, run: () => showToast(name) }, signal);
}

/** 설정 화면에 보일 스크립트 둘 (값은 메모리에만) @param {string} id @param {string} name */
function settingsScript(id, name) {
  const state = { enabled: { a: true, b: false }, options: { a: { fast: false, mode: 'x' } }, custom: {}, common: { options: {}, custom: {} } };
  registerSettings(
    /** @type {any} */ ({
      id,
      name,
      version: '1.0.0',
      items: [
        {
          id: 'a',
          name: '목록 명령어 (/tlist)',
          description: '과일 목록을 보인다. 설명이 길면 줄을 바꿔 오른쪽 칸 안에 들어가야 한다. '.repeat(3),
          places: ['body', 'palette'],
          options: [
            { key: 'fast', label: '빠르게', type: 'toggle' },
            { key: 'mode', label: '방식', type: 'select', choices: [{ value: 'x', label: '엑스' }, { value: 'y', label: '와이' }] },
          ],
          actions: [{ key: 'go', label: '실행' }],
        },
        { id: 'b', name: '/tdeco', places: ['body'] },
      ],
      common: [],
      read: () => structuredClone(state),
      setEnabled: (item, v) => void (state.enabled[item] = v),
      setOption: (item, key, v) => {
        state.options[item] = { ...state.options[item], [key]: v };
        state.custom[item] = true;
      },
      reset: (item) => void delete state.custom[item],
      runAction: async () => '실행했습니다',
      setCommonOption: () => {},
      resetCommon: () => {},
      runCommonAction: async () => '실행했습니다',
      resetAll: () => void (state.custom = {}),
    }),
    signal,
  );
}
settingsScript('ui-a', 'UI 테스트 A');
settingsScript('ui-b', 'UI 테스트 B');

// 페이지(사이트)의 키 핸들러: 화면 안에서 친 키가 여기에 닿으면 stopKeyLeaks가 새는 것이다
/** @type {{ type: string, key: string, phase: string }[]} */
const leaks = [];
for (const type of ['keydown', 'keyup', 'keypress']) {
  document.addEventListener(type, (e) => {
    if (e.composedPath().some((n) => n instanceof Element && n.hasAttribute(HOST_ATTRIBUTE))) leaks.push({ type, key: /** @type {KeyboardEvent} */ (e).key, phase: 'document' });
  }, true);
}

/** 테스트가 페이지에서 부르는 것 */
window.__ui = {
  ready: true,
  leaks,
  /** @param {boolean} dark */
  setDark(dark) {
    document.documentElement.classList.toggle('theme-dark', dark);
    document.documentElement.classList.toggle('theme-light', !dark);
  },
  openSettings,
  showToast,
  stop: () => ac.abort(),
};
