/**
 * 현재 페이지의 종류를 주소로 판별한다.
 * 기능 정의의 `pages` 배열에는 아래 PAGE 값을 쓴다.
 */
export const PAGE = Object.freeze({
  LIST: 'list', // 글 목록   /b/{채널}
  ARTICLE: 'article', // 글 보기 /b/{채널}/{글번호}
  WRITE: 'write', // 글쓰기   /b/{채널}/write
  EDIT: 'edit', // 글 수정   /b/{채널}/{글번호}/edit
  OTHER: 'other', // 그 밖의 페이지
});

/**
 * @param {Location | URL} [loc]
 * @returns {{ type: string, channel: string | null, articleId: string | null }}
 */
export function detectPage(loc = location) {
  const m = loc.pathname.match(/^\/b\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?\/?$/);
  if (!m) return { type: PAGE.OTHER, channel: null, articleId: null };

  const [, channel, second, third] = m;
  if (!second) return { type: PAGE.LIST, channel, articleId: null };
  if (second === 'write' && !third) return { type: PAGE.WRITE, channel, articleId: null };
  if (/^\d+$/.test(second)) {
    if (!third) return { type: PAGE.ARTICLE, channel, articleId: second };
    if (third === 'edit') return { type: PAGE.EDIT, channel, articleId: second };
  }
  return { type: PAGE.OTHER, channel, articleId: null };
}
