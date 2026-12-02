// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configure } from '../../../src/command/config.js';
import { setupCommandPalette } from '../../../src/command/palette/index.js';
import { registerCommand } from '../../../src/command/registry.js';

const tick = () => new Promise((r) => setTimeout(r, 0));

/** @type {AbortController} */
let ac;
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  configure({ isDark: () => false, hostAttribute: 'data-arca-command' });
  ac = new AbortController();
  setupCommandPalette(ac.signal);
});
afterEach(() => {
  ac.abort();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** @param {any} def */
const command = (def) => registerCommand({ description: def.name, places: ['palette'], ...def }, ac.signal);

const root = () => document.querySelector('[data-arca-command="command-palette"]')?.shadowRoot;
const input = () => /** @type {HTMLInputElement} */ (root()?.querySelector('.input'));
function palette() {
  const panel = /** @type {HTMLElement | null} */ (root()?.querySelector('.palette'));
  if (!panel || panel.hidden) return { open: false, rows: [], active: -1, status: '', flags: '' };
  const rows = [...root().querySelectorAll('.list [role="option"]')];
  return {
    open: true,
    rows: rows.map((r) => `${r.querySelector('.name')?.textContent} | ${r.querySelector('.desc')?.textContent}`),
    active: rows.findIndex((r) => r.getAttribute('aria-selected') === 'true'),
    status: root().querySelector('.status')?.textContent ?? '',
    flags: root().querySelector('.flags')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  };
}

/** @returns {KeyboardEvent} */
function key(k, { shift = false, target = /** @type {Element} */ (input() ?? document.body) } = {}) {
  const e = new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true, composed: true });
  target.dispatchEvent(e);
  return e;
}
/** 페이지에서 `/`로 열고 이어서 친다 */
async function open(text = '') {
  key('/', { target: document.body });
  await type(text);
}
/** 팔레트 입력창에 친다 */
async function type(text) {
  for (const ch of text) {
    const i = input();
    i.setRangeText(ch, i.selectionStart ?? i.value.length, i.selectionEnd ?? i.value.length, 'end');
    i.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
  }
  await tick();
}
async function backspace() {
  const i = input();
  i.value = i.value.slice(0, -1);
  i.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
  await tick();
}

const FRUITS = [{ label: '사과' }, { label: '바나나', detail: 'banana' }];

describe('열기·닫기', () => {
  it('입력 필드가 아닌 곳의 /로 열고 기본 동작을 막는다', () => {
    command({ name: 'thost' });
    const e = key('/', { target: document.body });
    expect(e.defaultPrevented).toBe(true);
    expect(palette().open).toBe(true);
    expect(input().value).toBe('/');
    expect(root()?.activeElement).toBe(input());
  });

  it('입력 필드에서 친 /는 그대로 둔다', () => {
    const field = document.createElement('input');
    document.body.append(field);
    expect(key('/', { target: field }).defaultPrevented).toBe(false);
    expect(palette().open).toBe(false);
  });

  it('Esc로 닫으면 열기 전 포커스로 돌려준다', async () => {
    const button = document.createElement('button');
    document.body.append(button);
    button.focus();
    await open();
    key('Escape');
    expect(palette().open).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it('/까지 지우면 닫는다', async () => {
    command({ name: 'thost' });
    await open();
    await backspace();
    expect(palette().open).toBe(false);
  });

  it('바깥을 누르면 닫는다', async () => {
    await open();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }));
    expect(palette().open).toBe(false);
  });
});

describe('명령어 고르기', () => {
  it('팔레트에서 쓸 수 있는 명령어를 이름순으로, 받는 것과 팔레트 설명을 보인다', async () => {
    command({ name: 'tlist', args: { label: '검색어', type: '과일' }, description: '목록', paletteDescription: '과일 목록' });
    command({ name: 'thost', description: '호스트' });
    registerCommand({ name: 'tbody', description: '본문만', places: ['body'] }, ac.signal);
    await open();
    expect(palette().rows).toEqual(['/thost | 호스트', '/tlist 검색어 [과일] | 과일 목록']);
  });

  it('등록이 바뀌면 열린 목록을 다시 맞춘다', async () => {
    command({ name: 'thost' });
    await open();
    const late = new AbortController();
    registerCommand({ name: 'tlate', description: '늦게', places: ['palette'] }, late.signal);
    expect(palette().rows).toHaveLength(2);
    late.abort();
    expect(palette().rows).toHaveLength(1);
  });

  it('없는 이름과 명령어가 없는 화면을 알린다', async () => {
    await open();
    expect(palette().status).toBe('이 화면에서 쓸 수 있는 명령어가 없습니다');
    command({ name: 'thost' });
    await type('x');
    expect(palette().status).toBe("'/x' 명령어가 없습니다");
  });

  it('앞부분으로 거르고 ↑↓로 옮기며, Enter는 강조한 명령어를 이름 뒤 글자와 실행한다', async () => {
    const a = vi.fn();
    const b = vi.fn();
    command({ name: 'tha', run: a });
    command({ name: 'thb', run: b });
    command({ name: 'tx', run: vi.fn() });
    await open('th');
    expect(palette().rows.map((r) => r.split(' | ')[0])).toEqual(['/tha', '/thb']);
    key('ArrowDown');
    expect(palette().active).toBe(1);
    key('ArrowDown');
    expect(palette().active).toBe(0);
    key('ArrowUp');
    key('Enter');
    await tick();
    expect(palette().open).toBe(false);
    expect(b).toHaveBeenCalledWith({ args: '', flags: {}, choice: undefined });
    expect(a).not.toHaveBeenCalled();
  });

  it('Tab은 이름을 채운다: 받는 것이 있으면 공백까지, 없으면 이름만', async () => {
    command({ name: 'tlist', args: { label: '검색어', type: '과일' }, run: vi.fn() });
    command({ name: 'thost', run: vi.fn() });
    await open('tl');
    key('Tab');
    expect(input().value).toBe('/tlist ');
    key('Escape');
    await open('th');
    key('Tab');
    expect(input().value).toBe('/thost');
  });

  it('플래그·인자를 읽어 run에 넘긴다', async () => {
    const run = vi.fn();
    command({ name: 'tcc', flags: [{ key: 'g', description: '모두' }], args: { label: '금액', type: '숫자' }, run });
    await open('tcc -g 1500');
    key('Enter');
    await tick();
    expect(run).toHaveBeenCalledWith({ args: '1500', flags: { g: true }, choice: undefined });
  });

  it('run이 던진 오류는 로그로 남긴다', async () => {
    command({ name: 'tbad', run: () => { throw new Error('실패'); } });
    await open('tbad');
    key('Enter');
    await tick();
    await tick();
    expect(console.error).toHaveBeenCalled();
  });
});

describe('후보 모드', () => {
  it('후보가 있는 명령어는 이름만으로 실행하지 않고 후보 모드로 넘어간다', async () => {
    const run = vi.fn();
    command({ name: 'tlist', suggest: () => FRUITS, run });
    await open('tli');
    key('Enter');
    await tick();
    expect(run).not.toHaveBeenCalled();
    expect(input().value).toBe('/tlist ');
    expect(palette().rows).toEqual(['사과 | ', '바나나 | banana']);
  });

  it('이름 뒤 글자로 suggest를 부르고 고른 후보로 run한다', async () => {
    const run = vi.fn();
    const suggest = vi.fn(({ args }) => FRUITS.filter((x) => x.label.includes(args)));
    command({ name: 'tlist', aliases: ['테스트목록'], suggest, run });
    await open('테스트목록 바');
    expect(suggest).toHaveBeenLastCalledWith({ args: '바', flags: {}, view: 'palette' });
    key('Enter');
    await tick();
    expect(run).toHaveBeenCalledWith({ args: '바', flags: {}, choice: { label: '바나나', detail: 'banana' } });
  });

  it('맞는 후보가 없으면 실행하지 않고 알린다 (힌트가 있으면 힌트)', async () => {
    const run = vi.fn();
    command({ name: 'tlist', suggest: ({ args }) => (args.length < 2 ? { hint: '두 글자 이상' } : []), run });
    await open('tlist 가');
    expect(palette().status).toBe('두 글자 이상');
    await type('나');
    expect(palette().status).toBe("'가나'에 맞는 후보가 없습니다");
    key('Enter');
    await tick();
    expect(run).not.toHaveBeenCalled();
    expect(palette().open).toBe(true);
  });

  it('Promise 후보는 받은 뒤에 그린다', async () => {
    /** @type {(v: any) => void} */
    let resolve = () => {};
    command({ name: 'tasync', suggest: () => new Promise((r) => (resolve = r)), run: vi.fn() });
    await open('tasync 가');
    expect(palette().rows).toEqual([]);
    resolve([{ label: '늦은 하나' }]);
    await tick();
    expect(palette().rows).toEqual(['늦은 하나 | ']);
  });

  it('옵션이 둘 이상인 후보는 세부 모드로, Esc는 첫 단계의 그 후보로 돌아간다', async () => {
    const run = vi.fn();
    const apple = { label: '사과', options: [{ label: '부사' }, { label: '홍옥' }] };
    command({ name: 'tsub', suggest: () => [{ label: '배' }, apple], run });
    await open('tsub 과');
    key('ArrowDown');
    key('Enter');
    expect(palette().rows).toEqual(['부사 | ', '홍옥 | ']);
    expect(palette().status).toMatch(/^사과: /);
    key('Escape');
    expect(palette().open).toBe(true);
    expect(palette().active).toBe(1);
    key('Enter');
    key('ArrowDown');
    key('Enter');
    await tick();
    expect(run).toHaveBeenCalledWith({ args: '과', flags: {}, choice: { label: '홍옥' } });
  });
});

describe('플래그 모드', () => {
  const flags = [
    { key: 'g', description: '모두' },
    { key: 'n', description: '개수', value: '<개수>' },
  ];

  it('-를 치면 더 쓸 옵션을 보이고 Tab으로 채운다', async () => {
    command({ name: 'tlist', flags, suggest: () => FRUITS, run: vi.fn() });
    await open('tlist -');
    expect(palette().rows).toEqual(['-g | 모두', '-n <개수> | 개수']);
    key('Tab');
    expect(input().value).toBe('/tlist -g ');
  });

  it('이름을 고르는 중에는 강조한 명령어의 옵션과 받는 것을 옵션 바에 보인다', async () => {
    command({ name: 'tlist', flags, args: { label: '검색어', type: '과일' }, run: vi.fn() });
    await open('tl');
    expect(palette().flags).toContain('-g');
    expect(palette().flags).toContain('-n <개수>');
    expect(palette().flags).toContain('검색어');
  });

  it('잘못 쓴 옵션은 실행하지 않는다', async () => {
    const run = vi.fn();
    command({ name: 'tlist', flags, args: { label: '검색어', type: '과일' }, run });
    await open('tlist -g -g 사');
    expect(palette().flags).toContain('두 번');
    key('Enter');
    await tick();
    expect(run).not.toHaveBeenCalled();
  });
});
