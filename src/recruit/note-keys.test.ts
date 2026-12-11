import { describe, it, expect } from 'vitest';
import { buildNoteKey, cohortNoteKeyPrefix, ALL_TEAMS, isValidNoteKey, MAX_NOTE_KEY_LENGTH, noteKeyCohortId } from './note-keys';

const COHORT = '11111111-2222-3333-4444-555555555555';

describe('공용 메모지 키', () => {
  it('기수·화면·팀이 다르면 서로 다른 메모지가 된다', () => {
    const a = buildNoteKey(COHORT, 'doc', '1팀 - 파주일산');
    const b = buildNoteKey(COHORT, 'doc', '2팀 - 서울');
    const c = buildNoteKey(COHORT, 'interview-console', '1팀 - 파주일산');
    expect(new Set([a, b, c]).size).toBe(3);
  });

  it('팀을 고르지 않으면 전체 메모지를 쓴다', () => {
    expect(buildNoteKey(COHORT, 'doc')).toBe(buildNoteKey(COHORT, 'doc', ALL_TEAMS));
    // 빈 문자열도 전체로 본다 — 필터 초기값이 비어 들어와도 키가 갈라지지 않게.
    expect(buildNoteKey(COHORT, 'doc', '')).toBe(buildNoteKey(COHORT, 'doc', ALL_TEAMS));
  });

  it('팀 이름에 콜론이 들어와도 기수·화면 구분이 깨지지 않는다', () => {
    const key = buildNoteKey(COHORT, 'doc', '1팀: 파주');
    expect(key.startsWith(`recruit:${COHORT}:doc:`)).toBe(true);
  });

  it('폐기 접두사가 그 기수의 메모지만 고른다', () => {
    const other = '99999999-8888-7777-6666-555555555555';
    const prefix = cohortNoteKeyPrefix(COHORT).replace(/%$/, '');
    expect(buildNoteKey(COHORT, 'doc', '1팀').startsWith(prefix)).toBe(true);
    expect(buildNoteKey(COHORT, 'interview-assign').startsWith(prefix)).toBe(true);
    expect(buildNoteKey(other, 'doc', '1팀').startsWith(prefix)).toBe(false);
  });
});

describe('isValidNoteKey — 폐기 접두사 밖의 메모를 막는다', () => {
  it('화면이 만드는 키는 받는다', () => {
    expect(isValidNoteKey(buildNoteKey(COHORT, 'doc', '1팀 - 파주일산'))).toBe(true);
    expect(isValidNoteKey(buildNoteKey(COHORT, 'interview-assign'))).toBe(true);
    expect(isValidNoteKey(buildNoteKey(COHORT, 'doc', '1팀: 파주'))).toBe(true);
  });

  it('기수 접두사가 없는 키는 거부한다 — 폐기해도 남는다', () => {
    expect(isValidNoteKey('recruit:doc')).toBe(false); // 예전 화면당 키
    expect(isValidNoteKey('아무거나')).toBe(false);
    expect(isValidNoteKey(`recruit:not-a-uuid:doc:ALL`)).toBe(false);
    expect(isValidNoteKey(null)).toBe(false);
  });

  it('지나치게 긴 키는 거부한다', () => {
    expect(isValidNoteKey(buildNoteKey(COHORT, 'doc', 'x'.repeat(MAX_NOTE_KEY_LENGTH)))).toBe(false);
  });
});

// 폐기는 대소문자를 가리는 LIKE 로 지운다. 대문자 키를 받거나 대문자 id 로 접두사를 만들면 메모지가 폐기를 빠져나간다.
describe('메모지 키 — 대소문자', () => {
  const C = '0f8fad5b-d9cb-469f-a165-70867728950e';
  it('대문자로 쓴 키는 받지 않는다', () => {
    expect(isValidNoteKey(`RECRUIT:${C}:doc:ALL`)).toBe(false);
    expect(isValidNoteKey(`recruit:${C.toUpperCase()}:doc:ALL`)).toBe(false);
  });
  it('폐기 접두사는 대문자 id 로 불러도 소문자다', () => {
    expect(cohortNoteKeyPrefix(C.toUpperCase())).toBe(`recruit:${C}:%`);
  });
  it('키에서 기수 id 를 꺼낸다', () => {
    expect(noteKeyCohortId(buildNoteKey(C, 'doc', '1팀'))).toBe(C);
    expect(noteKeyCohortId('아무거나')).toBeNull();
  });
});
