import { describe, expect, it, vi } from 'vitest';
import {
  registerCommand,
  listCommands,
  listFieldCommands,
  onCommandsChange,
  onCommandRefresh,
  namesOf,
  readSuggest,
  parseCommandLine,
  matchCommands,
} from '../../src/command/registry.js';

/** 테스트에 필요한 필드만 둔 명령어 @returns {any} */
const cmd = (name, places = ['palette', 'body', 'comment'], aliases) => ({ name, places, aliases });

describe('parseCommandLine', () => {
  it('이름은 소문자로, 인자는 앞뒤 공백을 뺀다', () => {
    expect(parseCommandLine('/TW  페코 ')).toEqual({ name: 'tw', args: '페코', rest: '  페코 ', hasArgs: true });
  });

  it('이름만', () => {
    expect(parseCommandLine('/tw')).toEqual({ name: 'tw', args: '', rest: '', hasArgs: false });
    expect(parseCommandLine('/')).toMatchObject({ name: '', hasArgs: false });
  });

  it('/로 시작하지 않으면 null', () => {
    expect(parseCommandLine('tw')).toBeNull();
  });
});

describe('matchCommands', () => {
  const twc = cmd('twc');
  const tw = cmd('tw', undefined, ['트위터']);
  const e = cmd('e');
  const all = [twc, tw, e];

  it('앞부분이 같은 것을 고르고 정확히 같은 이름을 앞에 둔다', () => {
    expect(matchCommands(all, 'tw', false)).toEqual([tw, twc]);
  });

  it('별명으로도 고른다', () => {
    expect(matchCommands(all, '트', false)).toEqual([tw]);
  });

  it('exact면 정확히 같은 것만', () => {
    expect(matchCommands(all, 'tw', true)).toEqual([tw]);
    expect(matchCommands(all, '트위터', true)).toEqual([tw]);
    expect(matchCommands(all, 't', true)).toEqual([]);
  });

  it('namesOf', () => {
    expect(namesOf(tw)).toEqual(['tw', '트위터']);
    expect(namesOf(e)).toEqual(['e']);
  });
});

describe('readSuggest', () => {
  const a = { label: 'a', value: 1 };
  const b = { label: 'b', value: 2 };

  it('결과가 없으면 빈 후보', () => {
    expect(readSuggest(undefined)).toEqual({ candidates: [], groups: null, hint: '' });
  });

  it('후보 배열', () => {
    expect(readSuggest([a, b])).toEqual({ candidates: [a, b], groups: null, hint: '' });
  });

  it('그룹은 후보를 펼쳐 둔다', () => {
    const groups = [
      { title: '1', candidates: [a] },
      { title: '2', candidates: [b] },
    ];
    expect(readSuggest({ groups })).toEqual({ candidates: [a, b], groups, hint: '' });
  });

  it('힌트', () => {
    expect(readSuggest({ hint: '검색어를 쳐 주세요' })).toEqual({ candidates: [], groups: null, hint: '검색어를 쳐 주세요' });
  });
});

describe('registerCommand', () => {
  it('places에 따라 목록에 들어가고 이름순으로 둔다', () => {
    const ac = new AbortController();
    registerCommand(cmd('zz', ['palette', 'body']), ac.signal);
    registerCommand(cmd('yy', ['comment']), ac.signal);
    registerCommand(cmd('xx', ['palette']), ac.signal);
    expect(listCommands().map((c) => c.name)).toEqual(['xx', 'zz']);
    expect(listFieldCommands(true).map((c) => c.name)).toEqual(['zz']);
    expect(listFieldCommands(false).map((c) => c.name)).toEqual(['yy']);
    ac.abort();
    expect(listCommands()).toEqual([]);
    expect(listFieldCommands(false)).toEqual([]);
  });

  it('넣고 뺄 때마다 알린다', () => {
    const watch = new AbortController();
    const ac = new AbortController();
    const fn = vi.fn();
    onCommandsChange(fn, watch.signal);
    registerCommand(cmd('a'), ac.signal);
    expect(fn).toHaveBeenCalledTimes(1);
    ac.abort();
    expect(fn).toHaveBeenCalledTimes(2);
    watch.abort();
    registerCommand(cmd('b'), new AbortController().signal);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('이미 abort된 signal이면 넣지 않는다', () => {
    const ac = new AbortController();
    ac.abort();
    registerCommand(cmd('gone'), ac.signal);
    expect(listCommands().some((c) => c.name === 'gone')).toBe(false);
  });

  it('refresh는 그 명령어로 refresher를 부르고, 뺀 뒤에는 아무것도 하지 않는다', () => {
    const watch = new AbortController();
    const ac = new AbortController();
    const def = cmd('r');
    const onRefresh = vi.fn();
    const onChange = vi.fn();
    onCommandRefresh(onRefresh, watch.signal);
    const { refresh } = registerCommand(def, ac.signal);
    onCommandsChange(onChange, watch.signal);
    refresh();
    expect(onRefresh).toHaveBeenCalledWith(def);
    expect(onChange).toHaveBeenCalledTimes(1);
    ac.abort();
    onRefresh.mockClear();
    onChange.mockClear();
    refresh();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    watch.abort();
  });
});
