// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { stopKeyLeaks } from '../src/key-leaks.js';
import { stopKeyLeaks as fromIndex } from '../src/index.js';
import { stopKeyLeaks as fromTheme } from '../src/theme.js';

/** Shadow DOM 호스트와 그 안의 입력 필드 */
function setup() {
  const host = document.createElement('div');
  document.body.append(host);
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<input>';
  return { host, input: root.querySelector('input') };
}

/** 페이지(사이트 단축키)가 document capture로 받은 키 */
function listenPage() {
  const seen = [];
  const handler = (e) => seen.push(`${e.type}:${e.key}`);
  for (const type of ['keydown', 'keyup', 'keypress']) document.addEventListener(type, handler, true);
  return seen;
}

const press = (el, type, key) => el.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, composed: true }));

afterEach(() => document.body.replaceChildren());

describe('stopKeyLeaks', () => {
  it('arca-command-client와 /theme에서 가져온다', () => {
    expect(fromIndex).toBe(stopKeyLeaks);
    expect(fromTheme).toBe(stopKeyLeaks);
  });

  it('호스트 안의 키는 페이지에 닿지 않고 keydown만 onKeyDown으로 받는다', () => {
    const { host, input } = setup();
    const page = listenPage();
    const got = [];
    stopKeyLeaks(host, (e) => got.push([e.key, e.composedPath()[0]]));
    for (const type of ['keydown', 'keypress', 'keyup']) press(input, type, 'a');
    expect(page).toEqual([]);
    expect(got).toEqual([['a', input]]);
  });

  it('호스트 밖의 키는 그대로 둔다', () => {
    const { host } = setup();
    const outside = document.createElement('input');
    document.body.append(outside);
    const page = listenPage();
    const got = [];
    stopKeyLeaks(host, (e) => got.push(e.key));
    press(outside, 'keydown', 'b');
    expect(page).toEqual(['keydown:b']);
    expect(got).toEqual([]);
  });

  it('돌려받은 함수를 부르면 다시 페이지에 닿는다', () => {
    const { host, input } = setup();
    const page = listenPage();
    const got = [];
    const release = stopKeyLeaks(host, (e) => got.push(e.key));
    release();
    press(input, 'keydown', 'c');
    expect(page).toEqual(['keydown:c']);
    expect(got).toEqual([]);
  });
});
