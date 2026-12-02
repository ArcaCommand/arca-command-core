import { twemoji } from './twemoji.js';

/**
 * 후보의 이미지(Candidate.picture). 명령어의 picture(key)로 이미지(Blob)를 받아 동그란 canvas로 그린다.
 * 받기 전·받지 못하면 이모지(twemoji)를 둔다. 다른 스크립트의 명령어면 이미지가 메시지(base64)로 온다.
 * CSP(img-src) 때문에 <img> 대신 createImageBitmap으로 풀어 canvas에 그린다(canvas는 img-src 검사를 받지 않는다).
 * 크기는 글자 크기(1em)를 따른다 (.photo 스타일은 피커·팔레트 CSS에 있다).
 */

/** 명령어의 picture 함수 → (key → 풀어 둔 이미지). 같은 이미지는 이 페이지에서 한 번만 받는다
 * @type {WeakMap<Function, Map<string, Promise<ImageBitmap | null>>>} */
const loaded = new WeakMap();
/** 다 받은 이미지 (바로 그리기용) @type {WeakMap<Promise<ImageBitmap | null>, ImageBitmap>} */
const done = new WeakMap();

/** @param {ImageBitmap} bitmap */
function toCanvas(bitmap) {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  return canvas;
}

/**
 * @param {((key: string) => Promise<Blob | null>) | undefined} load 명령어의 picture
 * @param {string | undefined} key 후보의 picture
 * @param {string} emoji 받기 전에 둘 이모지
 * @returns {Node | null} 그릴 이미지가 없으면 null (glyph를 그린다)
 */
export function drawPicture(load, key, emoji) {
  if (!load || !key) return null;
  let byKey = loaded.get(load);
  if (!byKey) loaded.set(load, (byKey = new Map()));
  let request = byKey.get(key);
  if (!request) {
    request = load(key)
      .then((blob) => (blob ? createImageBitmap(blob) : null))
      .catch(() => null);
    const r = request;
    r.then((bitmap) => {
      if (bitmap) done.set(r, bitmap);
      else byKey.delete(key); // 다음에 다시 받는다
    });
    byKey.set(key, request);
  }
  const span = document.createElement('span');
  span.className = 'photo';
  const ready = done.get(request);
  if (ready) {
    span.append(toCanvas(ready));
    return span;
  }
  span.append(twemoji(emoji));
  request.then((bitmap) => bitmap && span.replaceChildren(toCanvas(bitmap)));
  return span;
}
