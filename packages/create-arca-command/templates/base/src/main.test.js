import { describe, expect, it, vi } from 'vitest';

// 아카커맨드에 보내는 등록 정보(이름·title·쓸 수 있는 곳·순서)는 이 스크립트가 정한다.
// 그것을 화면에 그리는 일(팔레트·설정 화면·켜기/끄기)은 아카커맨드가 맡으므로 여기서는 보내는 값만 본다.

/** 무엇을 불러도 아무것도 하지 않는 객체 (registerCommand가 돌려주는 명령어 등) */
const noop = () => new Proxy(() => {}, { get: (_, key) => (key === 'then' ? undefined : noop()) });
const registered = [];

vi.mock('arca-command-client', () => ({ setupClientMenu: () => {}, setupClientNotice: () => {}, PAGE: {} }));
vi.mock('./client.js', () => ({
  PAGE: {},
  client: new Proxy(
    {
      // 아카커맨드와 이어지지 않은 채로 둔다
      ready: new Promise(() => {}),
      registerCommand: (def) => {
        registered.push(def);
        return noop();
      },
    },
    { get: (target, key) => (key in target ? target[key] : noop()) },
  ),
}));

await import('./main.js');

describe('명령어 등록', () => {
  it('등록 순서 (설정 화면 목록 순서)', () => {
    expect(registered.map((d) => d.name)).toEqual(['hello'{{#ui}}, 'hellobox'{{/ui}}]);
  });

  it('이름은 영문 소문자, title은 `이름 (/명령어)`', () => {
    for (const d of registered) {
      expect(d.name).toMatch(/^[a-z][a-z0-9]*$/);
      expect(d.title).toMatch(new RegExp(`^\\S.* \\(/${d.name}\\)$`));
    }
  });

  it('쓸 수 있는 곳과 설명이 있다', () => {
    for (const d of registered) {
      expect(d.places.length).toBeGreaterThan(0);
      expect(d.description).toBeTruthy();
    }
  });
});

describe('/hello', () => {
  const hello = () => registered.find((d) => d.name === 'hello');

  it('Enter로 고른 인사말을 넣는다', () => {
    expect(hello().enter({ options: { greeting: 'thanks' } })).toEqual({ write: '감사합니다!' });
  });

  it('모르는 설정 값이면 기본 인사말', () => {
    expect(hello().enter({ options: { greeting: 'x' } })).toEqual({ write: '안녕하세요!' });
  });
});
