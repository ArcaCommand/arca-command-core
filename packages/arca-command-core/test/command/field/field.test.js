// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { useFieldHarness, tick } from '../field-harness.js';

const f = useFieldHarness();

const FRUITS = [
  { label: '사과 apple', value: 'apple' },
  { label: '바나나 banana', value: 'banana' },
  { label: '키위 kiwi', value: 'kiwi' },
];

/** 후보 목록 명령어 (/tlist와 비슷하게) */
function listCommand(extra = {}) {
  const pick = vi.fn((c, ctx) => ({ write: `[${c.value}${ctx.flags.u ? '!' : ''}]` }));
  const suggest = vi.fn(({ args }) => FRUITS.filter((x) => x.label.includes(args)));
  f.command({
    name: 'tlist',
    aliases: ['테스트목록'],
    args: { label: '검색어', type: '과일' },
    flags: [
      { key: 'u', description: '대문자' },
      { key: 'n', description: '개수', value: '<개수>' },
    ],
    suggest,
    pick,
    ...extra,
  });
  return { pick, suggest };
}

describe('명령어 목록 (이름)', () => {
  it('직접 친 /에서 명령어 목록이 열린다', async () => {
    listCommand();
    f.command({ name: 'tother' });
    await f.type('/');
    const p = f.picker();
    expect(p.open).toBe(true);
    expect(p.layout).toBe('list');
    expect(p.items).toEqual(['/tlist tlist', '/tother tother']);
  });

  it('이름 앞부분으로 거르고, Enter는 첫 명령어 이름과 공백을 채운다', async () => {
    listCommand();
    f.command({ name: 'tother' });
    await f.type('/tl');
    expect(f.picker().items).toEqual(['/tlist tlist']);
    const e = await f.press('Enter');
    expect(e.defaultPrevented).toBe(true);
    expect(f.value).toBe('/tlist ');
    // 채운 `/`도 친 것으로 보아 이어 치면 후보가 뜬다
    await f.type('사');
    expect(f.picker().items).toEqual(['사과 apple']);
  });

  it('별명 앞부분을 쳤으면 그 별명으로 채운다', async () => {
    listCommand();
    await f.type('/테');
    await f.press('Enter');
    expect(f.value).toBe('/테스트목록 ');
  });

  it('붙여넣었거나 원래 있던 /는 명령어가 아니다', async () => {
    listCommand();
    f.setValue('/tlist 사');
    expect(f.picker().open).toBe(false);
  });

  it('글자 바로 뒤의 /는 명령어가 아니다', async () => {
    listCommand();
    await f.type('a/');
    expect(f.picker().open).toBe(false);
  });

  it('Esc로 닫은 /는 잊는다: 이어 쳐도 열리지 않고 Enter는 줄을 바꾼다', async () => {
    listCommand();
    await f.type('/t');
    expect((await f.press('Escape')).defaultPrevented).toBe(true);
    expect(f.picker().open).toBe(false);
    await f.type('list');
    expect(f.picker().open).toBe(false);
    expect((await f.press('Enter')).defaultPrevented).toBe(false);
    expect(f.value).toBe('/tlist\n');
  });

  it('맞는 명령어가 없으면 닫힌다', async () => {
    listCommand();
    await f.type('/x');
    expect(f.picker().open).toBe(false);
  });

  it('Tab·↑↓로 옮기고 끝에서 반대쪽 끝으로 돈다', async () => {
    listCommand();
    f.command({ name: 'tother' });
    await f.type('/');
    await f.press('Tab');
    expect(f.picker().active).toBe(0);
    await f.press('Tab');
    expect(f.picker().active).toBe(1);
    await f.press('Tab');
    expect(f.picker().active).toBe(0);
    await f.press('ArrowUp');
    expect(f.picker().active).toBe(1);
  });

  it('Shift+Enter는 명령어 없이 줄만 바꾼다', async () => {
    listCommand();
    await f.type('/t');
    expect((await f.press('Enter', { shift: true })).defaultPrevented).toBe(false);
  });

  it('이름을 끝까지 치면 그 명령어를 강조하고 옵션과 받는 것을 옵션 바에 보인다', async () => {
    listCommand();
    await f.type('/tlist');
    const p = f.picker();
    expect(p.active).toBe(0);
    expect(p.flags).toContain('-u');
    expect(p.flags).toContain('-n <개수>');
    expect(p.flags).toContain('검색어');
    expect(p.flags).toContain('과일');
  });

  it('noArgs 명령어는 고르면 이름을 채우고 바로 실행한다', async () => {
    const enter = vi.fn(() => ({ remove: true }));
    f.command({ name: 'tgo', noArgs: true, enter });
    await f.type('/tg');
    await f.press('Enter');
    expect(enter).toHaveBeenCalledTimes(1);
    expect(f.value).toBe('');
  });

  it('optionalArgs 명령어는 공백 없이 이름만 채운다', async () => {
    f.command({ name: 'tgrid', optionalArgs: true, enter: 'grid', suggest: () => [] });
    await f.type('/tg');
    await f.press('Enter');
    expect(f.value).toBe('/tgrid');
    expect(f.picker().active).toBe(0);
  });
});

describe('옵션과 인자 입력 단계', () => {
  it('-를 치면 더 쓸 옵션을 고르고, Enter는 첫 옵션을 채운다', async () => {
    listCommand();
    await f.type('/tlist -');
    expect(f.picker().items).toEqual(['-u 대문자', '-n <개수> 개수']);
    await f.press('Enter');
    expect(f.value).toBe('/tlist -u ');
  });

  it('이미 쓴 옵션은 목록에서 뺀다', async () => {
    listCommand();
    await f.type('/tlist -u');
    expect(f.picker().items).toEqual(['-n <개수> 개수']);
  });

  it('값을 기다리는 옵션 뒤에는 칠 것을 상태 표시줄에 보인다', async () => {
    listCommand();
    await f.type('/tlist -n ');
    const p = f.picker();
    expect(p.items).toEqual([]);
    expect(p.status).toContain('<개수> 치기');
  });

  it('두 번 쓴 옵션은 후보 대신 지우라는 안내와 옵션 바의 오류', async () => {
    const { suggest } = listCommand();
    await f.type('/tlist -u -u 사');
    const p = f.picker();
    expect(p.items).toEqual([]);
    expect(p.status).toContain('Backspace로 지우기');
    expect(p.flags).toContain('두 번');
    expect(suggest).not.toHaveBeenCalled();
  });

  it('없는 옵션은 경고만 하고 그대로 후보를 보인다', async () => {
    listCommand();
    await f.type('/tlist -x 사');
    const p = f.picker();
    expect(p.items).toEqual(['사과 apple']);
    expect(p.flags).toContain('없는 옵션');
  });

  it('이름 뒤 공백은 인자 입력 단계: 목록 없이 받는 것과 사용법', async () => {
    listCommand({ usage: 'Enter 목록' });
    await f.type('/tlist ');
    const p = f.picker();
    expect(p.open).toBe(true);
    expect(p.items).toEqual([]);
    expect(p.status).toBe('검색어 입력 · Enter 목록');
    expect(p.flags).toContain('옵션 · -로 쓰기');
  });
});

describe('후보 고르기', () => {
  it('인자를 치는 동안 후보를 보이고, Enter는 첫 후보를 골라 명령어 글자를 바꾼다', async () => {
    const { pick, suggest } = listCommand();
    await f.type('그대로 /tlist -u 바');
    expect(suggest).toHaveBeenLastCalledWith({ args: '바', flags: { u: true }, view: 'list' });
    expect(f.picker().items).toEqual(['바나나 banana']);
    await f.press('Enter');
    expect(pick.mock.calls[0][0]).toMatchObject({ value: 'banana' });
    expect(pick.mock.calls[0][1]).toMatchObject({ name: 'tlist', args: '바', flags: { u: true }, rich: false, ctrl: false, text: '/tlist -u 바' });
    expect(f.value).toBe('그대로 [banana!]');
    expect(f.picker().open).toBe(false);
  });

  it('write의 html·text 중 댓글창에는 text를 넣는다', async () => {
    listCommand({ pick: () => ({ write: { html: '<b>사과</b>', text: '사과' } }) });
    await f.type('/tlist 사');
    await f.press('Enter');
    expect(f.value).toBe('사과');
  });

  it('인자 뒤에 공백을 치면 닫힌다', async () => {
    listCommand();
    await f.type('/tlist 사 ');
    expect(f.picker().open).toBe(false);
  });

  it('후보가 없으면 empty 문구, 힌트를 주면 힌트를 보인다', async () => {
    listCommand({ list: { empty: '맞는 과일이 없습니다' } });
    await f.type('/tlist 수박');
    expect(f.picker().status).toBe('맞는 과일이 없습니다');
    f.command({ name: 'thint', suggest: () => ({ hint: '두 글자 이상' }) });
    await f.press('Escape');
    await f.type(' /thint 가');
    expect(f.picker().status).toBe('두 글자 이상');
  });

  it('Promise 후보는 받은 뒤에 보이고, 늦게 온 앞 결과는 버린다', async () => {
    /** @type {Record<string, (v: any) => void>} */
    const resolvers = {};
    f.command({ name: 'tasync', suggest: ({ args }) => new Promise((r) => (resolvers[args] = r)), pick: () => {} });
    await f.type('/tasync 가');
    await f.type('나');
    resolvers['가나']([{ label: '새 결과' }]);
    await tick();
    resolvers['가']([{ label: '늦은 앞 결과' }]);
    await tick();
    expect(f.picker().items).toEqual(['새 결과']);
  });

  it('refresh()는 열린 목록을 다시 맞춘다 (늦은 데이터)', async () => {
    let data = null;
    const handle = f.command({ name: 'tdata', suggest: () => (data ? [{ label: data }] : { hint: '불러오는 중' }), pick: () => {} });
    await f.type('/tdata 가');
    expect(f.picker().status).toBe('불러오는 중');
    data = '늦은 하나';
    handle.refresh();
    await tick();
    expect(f.picker().items).toEqual(['늦은 하나']);
  });

  it('Promise 결과는 끝난 뒤 쓰고, 그 사이 글자가 바뀌었으면 쓰지 않는다', async () => {
    /** @type {(v: any) => void} */
    let finish = () => {};
    listCommand({ pick: () => new Promise((r) => (finish = r)) });
    await f.type('/tlist 사');
    await f.press('Enter');
    f.setValue('다른 글자');
    finish({ write: '덮어씀' });
    await tick();
    expect(f.value).toBe('다른 글자');
  });

  it('Ctrl+Enter는 list.ctrlEnter가 있으면 목록을 둔 채 ctrl로 고르고, 없으면 사이트에 넘긴다', async () => {
    const pick = vi.fn(() => undefined);
    listCommand({ list: { ctrlEnter: '열기' }, pick });
    await f.type('/tlist 키');
    expect(f.picker().status).toContain('Ctrl+Enter 열기');
    expect((await f.press('Enter', { ctrl: true })).defaultPrevented).toBe(true);
    expect(pick.mock.calls[0][1].ctrl).toBe(true);
    expect(f.picker().open).toBe(true);
    await f.press('Escape');

    f.command({ name: 'tplain', suggest: () => FRUITS, pick: vi.fn() });
    await f.type(' /tplain 사');
    expect((await f.press('Enter', { ctrl: true })).defaultPrevented).toBe(false);
  });
});

describe('Enter로 연 목록·결과 값', () => {
  it("enter: 'list'는 인자 없는 suggest를 목록으로 열고, 글자가 그대로인 동안 둔다", async () => {
    const suggest = vi.fn(() => FRUITS);
    f.command({ name: 'topen', optionalArgs: true, enter: 'list', suggest, pick: (c) => ({ write: c.value }) });
    await f.type('/topen');
    await f.press('Enter');
    expect(suggest).toHaveBeenLastCalledWith({ args: '', flags: {}, view: 'list' });
    expect(f.picker().items).toEqual(FRUITS.map((x) => x.label));
    await f.press('Tab');
    await f.press('Tab');
    await f.press('Enter');
    expect(f.value).toBe('banana');
  });

  it('enter 함수의 remove는 명령어 글자를 지운다', async () => {
    f.command({ name: 'tdel', optionalArgs: true, enter: () => ({ remove: true }) });
    await f.type('앞 /tdel');
    await f.press('Enter');
    expect(f.value).toBe('앞 ');
  });

  it("open: 'grid'·'list' 결과로 목록·그리드를 연다", async () => {
    f.command({ name: 'tres', optionalArgs: true, enter: () => ({ open: 'grid' }), suggest: () => FRUITS, pick: () => {} });
    await f.type('/tres');
    await f.press('Enter');
    expect(f.picker().layout).toBe('grid');
  });

  it('명령어가 던진 오류는 잡아 로그로 남기고 글자는 그대로 둔다', async () => {
    f.command({ name: 'tthrow', optionalArgs: true, enter: () => { throw new Error('실패'); } });
    await f.type('/tthrow');
    await f.press('Enter');
    expect(f.value).toBe('/tthrow');
    expect(console.error).toHaveBeenCalled();
  });
});

describe('두 번째 단계 (options)', () => {
  const RED = { label: '사과', value: 'apple', options: [{ label: '부사', value: 'fuji' }, { label: '홍옥', value: 'jonathan' }] };
  const ONE = { label: '배', value: 'pear', options: [{ label: '신고', value: 'singo' }] };

  it('옵션이 둘 이상이면 목록을 그것으로 바꾸고, 고른 두 번째 단계 후보로 pick한다', async () => {
    const pick = vi.fn((c) => ({ write: c.value }));
    f.command({ name: 'tsub', suggest: () => [ONE, RED], pick });
    await f.type('/tsub 과');
    await f.press('Tab');
    await f.press('Tab');
    await f.press('Enter');
    const p = f.picker();
    expect(p.items).toEqual(['부사', '홍옥']);
    expect(p.status).toMatch(/^사과: /);
    // 두 번째 단계는 첫 항목을 강조한 채 열린다
    expect(p.active).toBe(0);
    await f.press('Tab');
    await f.press('Enter');
    expect(pick.mock.calls[0][0]).toEqual({ label: '홍옥', value: 'jonathan' });
    expect(f.value).toBe('jonathan');
  });

  it('Esc는 앞 단계로 돌아가 고르던 후보를 다시 강조한다', async () => {
    f.command({ name: 'tsub', suggest: () => [ONE, RED], pick: () => {} });
    await f.type('/tsub 과');
    await f.press('ArrowDown');
    await f.press('ArrowDown');
    await f.press('Enter');
    await f.press('Escape');
    await tick();
    const p = f.picker();
    expect(p.items).toEqual(['배', '사과']);
    expect(p.active).toBe(1);
  });

  it('옵션이 하나면 그것으로 바로 pick한다', async () => {
    const pick = vi.fn(() => undefined);
    f.command({ name: 'tsub', suggest: () => [ONE], pick });
    await f.type('/tsub 배');
    await f.press('Enter');
    expect(pick.mock.calls[0][0]).toEqual({ label: '신고', value: 'singo' });
  });
});

describe('그리드', () => {
  const groups = [
    { name: '빨강', candidates: [{ label: '사과', value: 'apple' }, { label: '딸기', value: 'berry' }] },
    { name: '노랑', candidates: [{ label: '바나나', value: 'banana' }] },
  ];

  function gridCommand() {
    const suggest = vi.fn(({ args }) => (args ? groups.flatMap((g) => g.candidates).filter((c) => c.label.includes(args)) : { groups }));
    const pick = vi.fn((c) => ({ write: c.value }));
    f.command({ name: 'tgrid', optionalArgs: true, enter: 'grid', suggest, pick, list: { placeholder: '과일 검색' } });
    return { suggest, pick };
  }

  it('검색어가 없으면 그룹으로, 치면 거른 후보를 보인다', async () => {
    const { suggest } = gridCommand();
    await f.type('/tgrid');
    await f.press('Enter');
    let p = f.picker();
    expect(p.layout).toBe('grid');
    expect(p.groups).toEqual(['빨강', '노랑']);
    expect(p.items).toEqual(['사과', '딸기', '바나나']);
    expect(f.searchInput().placeholder).toBe('과일 검색');
    await f.search('딸');
    expect(suggest).toHaveBeenLastCalledWith({ args: '딸', flags: {}, view: 'grid' });
    p = f.picker();
    expect(p.groups).toEqual([]);
    expect(p.items).toEqual(['딸기']);
  });

  it('검색창의 Enter로 고르면 닫고 명령어 글자를 바꾼다', async () => {
    const { pick } = gridCommand();
    await f.type('/tgrid');
    await f.press('Enter');
    await f.press('ArrowDown', { target: f.searchInput() });
    await f.press('ArrowRight', { target: f.searchInput() });
    await f.press('Enter', { target: f.searchInput() });
    expect(pick.mock.calls[0][0]).toEqual({ label: '딸기', value: 'berry' });
    expect(f.picker().open).toBe(false);
    expect(f.value).toBe('berry');
  });

  it('Esc로 닫으면 커서를 명령어 뒤로 돌려주고 그 /는 잊는다', async () => {
    gridCommand();
    await f.type('앞 /tgrid');
    await f.press('Enter');
    await f.press('Escape', { target: f.searchInput() });
    expect(f.picker().open).toBe(false);
    expect(document.activeElement).toBe(f.field);
    expect(f.caret).toBe('앞 /tgrid'.length);
    expect((await f.press('Enter')).defaultPrevented).toBe(false);
  });

  it('옵션이 둘 이상인 후보는 그리드를 닫고 명령어 아래 목록으로 두 번째 단계를 보인다', async () => {
    const sub = { label: '사과', value: 'apple', options: [{ label: '부사' }, { label: '홍옥' }] };
    f.command({ name: 'tgs', optionalArgs: true, enter: 'grid', suggest: () => [sub], pick: () => {} });
    await f.type('/tgs');
    await f.press('Enter');
    await f.press('Enter', { target: f.searchInput() });
    const p = f.picker();
    expect(p.layout).toBe('list');
    expect(p.items).toEqual(['부사', '홍옥']);
    // Esc는 그리드로 돌아간다
    await f.press('Escape');
    expect(f.picker().layout).toBe('grid');
  });
});
