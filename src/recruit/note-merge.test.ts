import { describe, it, expect } from 'vitest';
import { mergeNoteOnConflict, MINE_DIVIDER } from './note-merge';

describe('mergeNoteOnConflict (공용 메모지 충돌 합치기)', () => {
  it('내가 아무것도 안 고쳤으면 지금 글을 그대로 보여 준다', () => {
    expect(mergeNoteOnConflict('가', '가', '가\n나')).toBe('가\n나');
  });

  it('둘이 같은 글을 저장했으면 한 벌만 남긴다', () => {
    expect(mergeNoteOnConflict('가', '가\n나', '가\n나')).toBe('가\n나');
  });

  it('둘 다 끝에 덧붙였으면 남의 줄 뒤에 내 줄을 잇는다', () => {
    expect(mergeNoteOnConflict('가', '가\n내 줄', '가\n남의 줄')).toBe('가\n남의 줄\n내 줄');
  });

  it('빈 메모지에 둘이 동시에 처음 쓴 경우도 줄을 나눠 잇는다', () => {
    expect(mergeNoteOnConflict('', '내 줄', '남의 줄')).toBe('남의 줄\n내 줄');
  });

  it('중간을 고쳐서 자동으로 못 합치면 구분선 아래에 내 글을 통째로 남긴다 — 아무 글도 버리지 않는다', () => {
    const merged = mergeNoteOnConflict('가\n나', '가\n나 고침', '가 고침\n나');
    expect(merged.startsWith('가 고침\n나')).toBe(true);
    expect(merged).toContain(MINE_DIVIDER);
    expect(merged.endsWith('가\n나 고침')).toBe(true);
  });

  it('남이 지운 메모지에 내가 쓴 글도 버리지 않는다', () => {
    expect(mergeNoteOnConflict('가', '가\n나', '')).toContain('가\n나');
  });
});
