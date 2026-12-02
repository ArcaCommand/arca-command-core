/* global __BUILD_VERSION__ */
import { client } from '../client.js';
import { SCRIPT } from '../variant.js';
import {
  getFeatureOptions,
  hasCustomSettings,
  isFeatureEnabled,
  resetFeatureSettings,
  setFeatureEnabled,
  setFeatureOption,
  onSettingsChange,
} from './store.js';

/** 페이지 종류를 설정 화면에 보일 이름 */
const PAGE_LABELS = { list: '글 목록', article: '글 보기', write: '글쓰기', edit: '글 수정', other: '그 밖' };

/** 쓸 수 있는 곳의 이름과 풀이 (엔진 기본 이름 대신 아카라이브 화면 이름으로) */
const PLACE_LABELS = {
  body: { label: '게시물 작성', title: '글쓰기·글 수정 화면의 본문' },
  comment: { label: '댓글 작성', title: '글 보기 화면의 댓글창' },
  palette: { label: '명령어 입력', title: '입력 필드가 아닌 곳에서 / 를 누르면 뜨는 명령어 팔레트 (모든 화면)' },
};

/**
 * 이 스크립트의 설정을 아카커맨드의 설정 화면에 탭 하나로 등록한다(client.registerSettings). 기능 켜기/끄기와 상관없이 항상 쓸 수 있어야 하므로 main.js가 호출한다.
 * 화면은 아카커맨드가 그리고, 값의 저장은 여기(store.js)서 한다. 바꾼 값은 main.js가 저장소 변경을 받아 반영한다.
 * 여는 길: Tampermonkey 메뉴의 `설정`, `/settings`(`/설정`). 둘 다 아카커맨드가 둔다
 *
 * @param {{
 *   features: import('../features/index.js').Feature[],
 *   page: typeof client.page,
 *   signal: AbortSignal,
 * }} options
 */
export function setupSettings({ features, page, signal }) {
  /** @param {string} id */
  const byId = (id) => {
    const f = features.find((x) => x.id === id);
    if (!f) throw new Error(`없는 기능: ${id}`);
    return f;
  };

  const settings = client.registerSettings(
    {
      id: SCRIPT.id,
      name: SCRIPT.name,
      version: __BUILD_VERSION__,
      placeLabels: PLACE_LABELS,
      items: features
        .filter((f) => !f.library)
        .map((f) => ({
          id: f.id,
          name: f.name,
          description: f.description,
          places: f.places,
          pagesText: describePages(f.pages),
          here: f.pages.includes(page.type),
          options: f.options,
          actions: wireActions(f),
        })),
      // 의존 모듈은 명령어와 따로 공통 설정의 섹션으로 넘긴다 (켜고 끄지 않는다)
      common: features
        .filter((f) => f.library)
        .map((f) => ({ id: f.id, title: f.name, description: f.description, options: f.options, actions: wireActions(f) })),
      read: () => ({
        enabled: Object.fromEntries(features.map((f) => [f.id, isFeatureEnabled(f)])),
        options: Object.fromEntries(features.map((f) => [f.id, getFeatureOptions(f)])),
        custom: Object.fromEntries(features.map((f) => [f.id, hasCustomSettings(f)])),
      }),
      setEnabled: (id, enabled) => setFeatureEnabled(byId(id), enabled),
      setOption: (id, key, value) => setFeatureOption(byId(id), key, value),
      reset(id) {
        for (const f of id ? [byId(id)] : features) resetFeatureSettings(f);
      },
      async runAction(id, key) {
        const action = byId(id).actions?.find((a) => a.key === key);
        if (!action) throw new Error(`없는 동작: ${id}/${key}`);
        return action.run();
      },
    },
    signal,
  );
  // 다른 탭에서 바꾼 값도 열린 설정 화면에 보인다
  onSettingsChange(() => settings.changed(), signal);
}

/** 동작 버튼: 실행할 함수(run)는 넘기지 않는다. 누르면 runAction으로 호출한다 @param {import('../features/index.js').Feature} f */
function wireActions(f) {
  return f.actions?.map(({ key, label, description, busyText }) => ({ key, label, description, busyText }));
}

/** @param {string[]} pages */
function describePages(pages) {
  const all = Object.keys(PAGE_LABELS);
  if (all.every((p) => pages.includes(p))) return '모든 화면';
  return pages.map((p) => PAGE_LABELS[p] ?? p).join(' · ');
}
