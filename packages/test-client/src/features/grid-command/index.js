import { client } from '../../client.js';
import { FRUITS, fruitLabel, fruitPicture, searchFruits } from '../test-module/api.js';

/** 두 번째 단계(options)가 있는 과일 */
const VARIETIES = {
  apple: [
    { label: '사과 풋사과', glyph: '🍏', value: 'green-apple' },
    { label: '사과 빨간 사과', glyph: '🍎', value: 'red-apple' },
  ],
};

/** @param {import('../test-module/api.js').Fruit} fruit @param {[number, number] | null} hit */
const candidate = (fruit, hit) => ({
  label: fruitLabel(fruit),
  hit,
  glyph: fruit.glyph,
  // 이미지는 정의의 picture(key)가 준다 (받기 전에는 glyph)
  picture: `fruit:${fruit.id}`,
  value: fruit.id,
  options: VARIETIES[/** @type {keyof typeof VARIETIES} */ (fruit.id)],
});

/**
 * /tgrid: 그리드 피커를 테스트한다.
 * - 인자 없이 Enter → 검색창과 그리드(enter: 'grid'), 검색어가 없으면 그룹(groups), 있으면 후보
 * - 이름만으로도 되는 명령어(optionalArgs)
 * - 후보 이미지(picture): 메시지로 PNG를 받아 그린다
 * - 두 번째 단계(options): 사과를 고르면 품종을 한 번 더 고른다
 * @type {import('../index.js').Feature}
 */
export default {
  id: 'grid-command',
  name: '/tgrid 그리드',
  description: '그리드 피커·그룹·후보 이미지·두 번째 단계를 테스트한다.',
  pages: ['list', 'article', 'write', 'edit', 'other'],
  places: ['body', 'comment'],
  defaultEnabled: true,
  requires: ['test-module'],
  run({ signal }) {
    client.registerCommand(
      {
        name: 'tgrid',
        places: ['body', 'comment'],
        description: '과일 그리드 (테스트)',
        glyph: '🔳',
        usage: 'Enter 그리드 피커',
        args: { label: '검색어', type: '과일 이름' },
        optionalArgs: true,
        enter: 'grid',
        list: { title: '과일 그리드', placeholder: '과일 검색', empty: '맞는 과일이 없습니다' },
        suggest({ args, view }) {
          if (view === 'grid' && !args.trim()) {
            const groups = [...new Set(FRUITS.map((f) => f.group))];
            return { groups: groups.map((name) => ({ name, candidates: FRUITS.filter((f) => f.group === name).map((f) => candidate(f, null)) })) };
          }
          return searchFruits(args).map(({ fruit, hit }) => candidate(fruit, hit));
        },
        pick(choice) {
          const text = `${choice.glyph ?? ''}${choice.label}`;
          return { write: { html: `<span data-test="tgrid">${text}</span>&nbsp;`, text: `${text} ` } };
        },
        picture: fruitPicture,
      },
      signal,
    );
  },
};
