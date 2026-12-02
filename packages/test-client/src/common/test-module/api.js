/**
 * 테스트 모듈의 공개 입구. 테스트 명령어가 함께 쓰는 과일 데이터와 이미지를 준다 (명령어가 공통 모듈의 api.js를 가져다 쓴다).
 */

/** @typedef {{ id: string, ko: string, glyph: string, group: string, color: string }} Fruit */

/** @type {Fruit[]} */
export const FRUITS = [
  { id: 'apple', ko: '사과', glyph: '🍎', group: '빨강', color: '#e53935' },
  { id: 'cherry', ko: '체리', glyph: '🍒', group: '빨강', color: '#c62828' },
  { id: 'strawberry', ko: '딸기', glyph: '🍓', group: '빨강', color: '#ef5350' },
  { id: 'banana', ko: '바나나', glyph: '🍌', group: '노랑', color: '#fdd835' },
  { id: 'lemon', ko: '레몬', glyph: '🍋', group: '노랑', color: '#fbc02d' },
  { id: 'grape', ko: '포도', glyph: '🍇', group: '보라', color: '#7e57c2' },
  { id: 'melon', ko: '멜론', glyph: '🍈', group: '초록', color: '#9ccc65' },
  { id: 'kiwi', ko: '키위', glyph: '🥝', group: '초록', color: '#689f38' },
];

/** @param {string} id */
export const fruitById = (id) => FRUITS.find((f) => f.id === id) ?? null;

/** 후보에 보일 이름 @param {Fruit} f */
export const fruitLabel = (f) => `${f.ko} ${f.id}`;

/**
 * 한국어·영어 이름으로 찾는다. 검색어가 없으면 모두. hit는 label(fruitLabel)에서 맞은 자리
 * @param {string} query
 * @returns {{ fruit: Fruit, hit: [number, number] | null }[]}
 */
export function searchFruits(query) {
  const q = query.trim().toLowerCase();
  if (!q) return FRUITS.map((fruit) => ({ fruit, hit: null }));
  return FRUITS.flatMap((fruit) => {
    const label = fruitLabel(fruit).toLowerCase();
    const at = label.indexOf(q);
    return at < 0 ? [] : [{ fruit, hit: /** @type {[number, number]} */ ([at, at + q.length]) }];
  });
}

/**
 * 글자를 넣은 동그란 이미지 (PNG). 후보 이미지(picture)·이미지 업로드 테스트에 쓴다
 * @param {string} color @param {string} text @param {number} [size]
 * @returns {Promise<Blob>}
 */
export function drawBadge(color, text, size = 96) {
  const canvas = new OffscreenCanvas(size, size);
  const g = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'));
  g.fillStyle = color;
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff';
  g.font = `bold ${Math.round(size * 0.45)}px sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, size / 2, size / 2 + 2);
  return canvas.convertToBlob({ type: 'image/png' });
}

/** 후보의 picture 키(`fruit:<id>`)로 이미지를 준다. 모르는 키면 null @param {string} key */
export async function fruitPicture(key) {
  const f = fruitById(key.replace(/^fruit:/, ''));
  return f ? drawBadge(f.color, f.id[0].toUpperCase()) : null;
}
