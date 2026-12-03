// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { renderKeyHint } from '../src/key-hint.js';

const render = (text, options) => {
  const el = document.createElement('div');
  renderKeyHint(el, text, options);
  return el;
};
const keys = (el) => [...el.querySelectorAll('kbd')].map((k) => k.textContent);

describe('renderKeyHint', () => {
  it('조각마다 묶음을 두고 키 이름만 kbd로 그린다', () => {
    const el = render('↑↓ 고르기 · Enter 실행 · Esc 닫기');
    expect([...el.querySelectorAll('.key-item')].map((s) => s.textContent)).toEqual(['↑↓ 고르기', 'Enter 실행', 'Esc 닫기']);
    expect(keys(el)).toEqual(['↑↓', 'Enter', 'Esc']);
  });

  it('textContent는 원래 문구 그대로다', () => {
    const text = '사과: Enter 넣기 · Ctrl+Enter 열기 · Tab·↑↓ 이동 · Backspace로 지우기';
    expect(render(text).textContent).toBe(text);
  });

  it('Tab·↑↓·Ctrl+Enter는 키마다 나눈다', () => {
    expect(keys(render('Ctrl+Enter 열기 · Tab·↑↓ 이동'))).toEqual(['Ctrl', 'Enter', 'Tab', '↑↓']);
  });

  it('글자 사이·뒤에 붙은 키도 찾는다', () => {
    expect(keys(render('사과: Enter 넣기'))).toEqual(['Enter']);
    expect(keys(render('Backspace로 지우기'))).toEqual(['Backspace']);
    expect(keys(render('검색어 입력 · Enter 그리드 피커'))).toEqual(['Enter']);
  });

  it('영문 낱말 안의 글자는 키가 아니다', () => {
    expect(keys(render('Entered · Tabs · Escape'))).toEqual([]);
  });

  it('키가 없으면 글자 그대로 둔다', () => {
    const el = render("'가나'에 맞는 후보가 없습니다");
    expect(el.children).toHaveLength(0);
    expect(el.textContent).toBe("'가나'에 맞는 후보가 없습니다");
  });

  it('기호가 있는 키는 data-sym에 둔다', () => {
    const el = render('Enter 넣기 · Tab·↑↓ 이동 · Esc 닫기 · Backspace로 지우기');
    expect([...el.querySelectorAll('kbd')].map((k) => k.dataset.sym ?? '')).toEqual(['↵', '⇥', '', 'esc', '⌫']);
  });

  it('[키, 설명] 목록은 키 자리를 그대로 키로 그린다', () => {
    const el = render([['Ctrl+Enter', '넣기'], ['Tab·↑↓', '이동'], ['F2', '이름 고치기'], ['1~9', '번째 고르기'], ['Esc']]);
    expect(keys(el)).toEqual(['Ctrl', 'Enter', 'Tab', '↑↓', 'F2', '1~9', 'Esc']);
    expect(el.textContent).toBe('Ctrl+Enter 넣기 · Tab·↑↓ 이동 · F2 이름 고치기 · 1~9 번째 고르기 · Esc');
  });

  it('+ 하나뿐인 키는 나누지 않는다', () => {
    expect(keys(render([['+', '늘리기']]))).toEqual(['+']);
  });

  it('compact는 key-compact 클래스를 켜고 끈다', () => {
    const el = render('Enter 넣기', { compact: true });
    expect(el.classList.contains('key-compact')).toBe(true);
    renderKeyHint(el, 'Enter 넣기');
    expect(el.classList.contains('key-compact')).toBe(false);
  });
});
