import { describe, it, expect } from 'vitest';
import { disambiguateNames, phoneTail } from './name-label';

// 이름·번호는 전부 가짜다(CLAUDE.md 규칙 #4 — 실명·실제 번호를 테스트 픽스처에 넣지 않는다).

describe('disambiguateNames', () => {
  it('이름이 겹치지 않으면 그대로 둔다', () => {
    const m = disambiguateNames([
      { id: 'a', name: '가나다', phone: '010-0000-0013' },
      { id: 'b', name: '라마바', phone: '010-0000-0045' },
    ]);
    expect(m.get('a')).toBe('가나다');
    expect(m.get('b')).toBe('라마바');
  });

  it('겹치는 사람에게만 뒷자리 4자를 괄호로 붙인다', () => {
    const m = disambiguateNames([
      { id: 'a', name: '가나다', phone: '010-0000-0013' },
      { id: 'b', name: '가나다', phone: '01000000045' },
      { id: 'c', name: '라마바', phone: '010-0000-0077' },
    ]);
    expect(m.get('a')).toBe('가나다(0013)');
    expect(m.get('b')).toBe('가나다(0045)');
    expect(m.get('c')).toBe('라마바');
  });

  it('공백만 다른 이름도 겹치는 것으로 본다', () => {
    const m = disambiguateNames([
      { id: 'a', name: '가나다', phone: '010-0000-0013' },
      { id: 'b', name: '가 나다', phone: '010-0000-0045' },
    ]);
    expect(m.get('a')).toBe('가나다(0013)');
    expect(m.get('b')).toBe('가 나다(0045)');
  });

  it('번호가 없으면 겹쳐도 이름 그대로다', () => {
    const m = disambiguateNames([
      { id: 'a', name: '가나다', phone: null },
      { id: 'b', name: '가나다', phone: '010-0000-0045' },
    ]);
    expect(m.get('a')).toBe('가나다');
    expect(m.get('b')).toBe('가나다(0045)');
  });
});

describe('phoneTail', () => {
  it('숫자만 모아 뒤 4자를 돌려준다', () => {
    expect(phoneTail('010-0000-0013')).toBe('0013');
    expect(phoneTail('+82 10 0000 0013')).toBe('0013');
  });

  it('숫자가 없으면 null', () => {
    expect(phoneTail('')).toBeNull();
    expect(phoneTail(null)).toBeNull();
    expect(phoneTail(undefined)).toBeNull();
  });
});
