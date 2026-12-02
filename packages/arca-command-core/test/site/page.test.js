import { describe, expect, it } from 'vitest';
import { detectPage, PAGE } from '../../src/site/page.js';

const at = (path) => detectPage(new URL(`https://arca.live${path}`));

describe('detectPage', () => {
  it('글 목록', () => {
    expect(at('/b/hololive')).toEqual({ type: PAGE.LIST, channel: 'hololive', articleId: null });
    expect(at('/b/hololive/?p=2')).toEqual({ type: PAGE.LIST, channel: 'hololive', articleId: null });
  });

  it('글 보기', () => {
    expect(at('/b/hololive/123456')).toEqual({ type: PAGE.ARTICLE, channel: 'hololive', articleId: '123456' });
  });

  it('글쓰기', () => {
    expect(at('/b/hololive/write')).toEqual({ type: PAGE.WRITE, channel: 'hololive', articleId: null });
  });

  it('글 수정', () => {
    expect(at('/b/hololive/123456/edit')).toEqual({ type: PAGE.EDIT, channel: 'hololive', articleId: '123456' });
  });

  it('그 밖의 페이지', () => {
    expect(at('/')).toEqual({ type: PAGE.OTHER, channel: null, articleId: null });
    expect(at('/u/@someone')).toEqual({ type: PAGE.OTHER, channel: null, articleId: null });
    expect(at('/b/hololive/write/x')).toEqual({ type: PAGE.OTHER, channel: 'hololive', articleId: null });
    expect(at('/b/hololive/1/edit/x')).toEqual({ type: PAGE.OTHER, channel: null, articleId: null });
    expect(at('/b/hololive/abc')).toEqual({ type: PAGE.OTHER, channel: 'hololive', articleId: null });
    expect(at('/b/hololive/123/delete')).toEqual({ type: PAGE.OTHER, channel: 'hololive', articleId: null });
  });
});
