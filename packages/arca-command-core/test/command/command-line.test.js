import { describe, expect, it } from 'vitest';
import {
  parseArgs,
  remainingFlags,
  flagLine,
  flagText,
  argsText,
  usageText,
  matchFieldCommand,
} from '../../src/command/command-line.js';

/** @type {import('../../src/command/command-line.js').FlagSpec[]} */
const specs = [
  { key: 'g', description: '졸업 멤버도' },
  { key: 's', description: '서브 계정' },
  { key: 'n', description: '개수', value: '<개수>' },
];
const [, , N] = specs;

describe('parseArgs', () => {
  it('플래그를 등록하지 않은 명령어는 이름 뒤 글자를 모두 인자로 본다', () => {
    const line = parseArgs(' -g 페코', []);
    expect(line.flags).toEqual({});
    expect(line.args).toBe('-g 페코');
    expect(line.error).toBeNull();
  });

  it('빈 글자', () => {
    expect(parseArgs('', specs)).toMatchObject({ flags: {}, args: '', error: null, typing: null });
  });

  it('플래그와 인자를 나눈다', () => {
    expect(parseArgs(' -g 페코', specs)).toMatchObject({ flags: { g: true }, args: '페코', error: null, typing: null });
  });

  it('묶어 쓴 플래그', () => {
    expect(parseArgs(' -gs 페코', specs).flags).toEqual({ g: true, s: true });
  });

  it('값을 받는 플래그는 다음 토큰을 값으로 받는다 (묶음에서는 마지막 글자)', () => {
    expect(parseArgs(' -gn 3 페코', specs)).toMatchObject({ flags: { g: true, n: '3' }, args: '페코', error: null });
  });

  it('값은 -로 시작해도 값이다', () => {
    expect(parseArgs(' -n -1', specs).flags).toEqual({ n: '-1' });
  });

  it('값을 받는 플래그가 묶음의 마지막이 아니면 오류', () => {
    expect(parseArgs(' -ng 3', specs).error).toMatch(/마지막/);
  });

  it('같은 플래그를 두 번 쓰면 오류', () => {
    expect(parseArgs(' -g -g 페코', specs).error).toMatch(/두 번/);
  });

  it('인자가 처음 나온 뒤의 -g는 인자다', () => {
    expect(parseArgs(' 페코 -g', specs)).toMatchObject({ flags: {}, args: '페코 -g' });
  });

  it('-- 뒤는 -로 시작해도 인자다', () => {
    expect(parseArgs(' -- -1500', specs)).toMatchObject({ flags: {}, args: '-1500' });
  });

  it('없는 플래그는 오류가 아니라 unknown으로 모으고 무시한다', () => {
    expect(parseArgs(' -xgx 페코', specs)).toMatchObject({ flags: { g: true }, unknown: ['x'], args: '페코', error: null });
  });

  it('rawArgs는 끝 공백을 그대로 둔다', () => {
    expect(parseArgs(' -g 페코 ', specs)).toMatchObject({ args: '페코', rawArgs: '페코 ' });
  });

  describe('치는 중 (typing·waiting)', () => {
    it('끝에서 -만 쳤으면 플래그를 치기 시작한 것', () => {
      expect(parseArgs(' -', specs).typing).toEqual({ kind: 'flags', token: '-' });
    });

    it('공백 전의 플래그 묶음', () => {
      expect(parseArgs(' -g', specs)).toMatchObject({ typing: { kind: 'flags', token: '-g' }, waiting: null, flags: { g: true } });
    });

    it('공백 전의 값 받는 플래그는 값을 기다린다', () => {
      expect(parseArgs(' -n', specs)).toMatchObject({ typing: { kind: 'flags', token: '-n' }, waiting: N });
    });

    it('공백 뒤 값을 기다리면 typing은 value이고 값이 빠졌다는 오류를 둔다', () => {
      const line = parseArgs(' -n ', specs);
      expect(line.typing).toEqual({ kind: 'value', flag: N });
      expect(line.waiting).toBe(N);
      expect(line.error).toMatch(/<개수>/);
    });

    it('공백을 쳤으면 플래그를 다 친 것', () => {
      expect(parseArgs(' -g ', specs).typing).toBeNull();
    });
  });
});

describe('remainingFlags', () => {
  it('쓴 것과 치는 중인 묶음의 글자는 뺀다', () => {
    expect(remainingFlags(specs, parseArgs(' -g', specs)).map((s) => s.key)).toEqual(['s', 'n']);
    expect(remainingFlags(specs, parseArgs(' -s -g', specs)).map((s) => s.key)).toEqual(['n']);
  });

  it('값을 기다리는 플래그 뒤에는 묶을 수 없다', () => {
    expect(remainingFlags(specs, parseArgs(' -n', specs))).toEqual([]);
  });
});

describe('flagLine', () => {
  it('옵션도 받는 것도 없으면 null', () => {
    expect(flagLine(undefined, null)).toBeNull();
    expect(flagLine(specs, null)).toBeNull();
  });

  it('옵션이 없는 명령어는 noneLabel을 보인다', () => {
    expect(flagLine([], null, { noneLabel: '옵션 없음' })).toEqual({ label: '옵션 없음', chips: [], arg: null });
  });

  it('all이면 쓸 수 있는 옵션을 모두 보인다', () => {
    expect(flagLine(specs, null, { all: true })).toEqual({
      label: '옵션',
      chips: [{ text: '-g' }, { text: '-s' }, { text: '-n <개수>' }],
      arg: null,
    });
  });

  it('쓴 옵션과 없는 옵션, 무시한다는 안내', () => {
    expect(flagLine(specs, parseArgs(' -g -x', specs))).toEqual({
      label: '쓴 옵션',
      chips: [
        { text: '-g', kind: 'on' },
        { text: '-x', kind: 'bad' },
      ],
      message: '-x은(는) 없는 옵션이라 무시합니다',
      arg: null,
    });
  });

  it('값을 받은 옵션은 값까지 보인다', () => {
    expect(flagLine(specs, parseArgs(' -n 3 페코', specs))?.chips).toEqual([{ text: '-n 3', kind: 'on' }]);
  });

  it('값을 기다리는 중의 "값이 빠졌다"는 오류로 보이지 않는다', () => {
    expect(flagLine(specs, parseArgs(' -n ', specs))).toEqual({
      label: '쓴 옵션',
      chips: [{ text: '-n <개수>', kind: 'wait' }],
      message: null,
      arg: null,
    });
  });

  it('잘못 쓴 옵션은 오류를 보인다', () => {
    expect(flagLine(specs, parseArgs(' -g -g ', specs))?.message).toMatch(/두 번/);
  });

  it('받는 것은 아래 줄로', () => {
    expect(flagLine(undefined, null, { args: { label: '검색어', type: '이름 | 기수' } })).toEqual({
      label: '',
      chips: [],
      arg: { label: '검색어', text: '이름 | 기수' },
    });
  });
});

describe('사용법 글자', () => {
  it('flagText', () => {
    expect(flagText(specs[0])).toBe('-g');
    expect(flagText(N)).toBe('-n <개수>');
  });

  it('argsText', () => {
    expect(argsText(undefined)).toBe('');
    expect(argsText({ label: '금액', type: '예: 1500원' })).toBe('금액 [예: 1500원]');
  });

  it('usageText는 받는 것과 사용법을 잇는다', () => {
    expect(usageText({ args: { label: '검색어', type: '이름 | 기수' }, usage: 'Enter 그리드 피커' })).toBe(
      '검색어 [이름 | 기수] · Enter 그리드 피커',
    );
    expect(usageText({ usage: 'Enter 에디터' })).toBe('Enter 에디터');
    expect(usageText({})).toBe('');
  });
});

describe('matchFieldCommand', () => {
  it('줄 처음의 명령어', () => {
    expect(matchFieldCommand('/tw 페코', ['tw'])).toMatchObject({ start: 0, name: 'tw', rest: ' 페코', line: { args: '페코' } });
  });

  it('공백 뒤의 명령어', () => {
    expect(matchFieldCommand('안녕 /tw', ['tw'])).toMatchObject({ start: 3, name: 'tw', rest: '' });
  });

  it('글자 바로 뒤의 /는 명령어가 아니다', () => {
    expect(matchFieldCommand('a/tw', ['tw'])).toBeNull();
  });

  it('이름이 끝까지 같아야 한다', () => {
    expect(matchFieldCommand('/twx', ['tw'])).toBeNull();
  });

  it('별명', () => {
    expect(matchFieldCommand('/트위터 페코', ['tw', '트위터'])).toMatchObject({ name: '트위터' });
  });

  it('이름의 정규식 글자는 글자 그대로 본다', () => {
    expect(matchFieldCommand('/cxc', ['c.c'])).toBeNull();
    expect(matchFieldCommand('/c.c', ['c.c'])).toMatchObject({ name: 'c.c' });
  });

  it('커서에 가장 가까운 명령어를 읽는다', () => {
    expect(matchFieldCommand('/tw a /tw b', ['tw'])).toMatchObject({ start: 6, rest: ' b' });
  });

  it('다음 줄은 명령어가 아니다', () => {
    expect(matchFieldCommand('/tw\n', ['tw'])).toBeNull();
    expect(matchFieldCommand('/tw\n페코', ['tw'])).toBeNull();
  });

  it('끝 공백은 rest에 그대로 둔다', () => {
    expect(matchFieldCommand('/tw 페코 ', ['tw'])?.rest).toBe(' 페코 ');
  });

  it('플래그를 함께 읽는다', () => {
    expect(matchFieldCommand('/tw -g 페코', ['tw'], specs)?.line).toMatchObject({ flags: { g: true }, args: '페코' });
  });
});
