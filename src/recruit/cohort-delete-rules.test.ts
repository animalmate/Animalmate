import { describe, it, expect } from 'vitest';
// cohorts.ts 가 아니라 cohort-delete-rules.ts 에서 가져온다 — cohorts.ts 는 db/client 를 import 한다.
import { cohortDeleteBlock, parseCohortDeleteFailure } from './cohort-delete-rules';

describe('기수 삭제 판정 규칙', () => {
  it('존재하지 않는 기수는 404 not_found 로 거절한다', () => {
    expect(
      cohortDeleteBlock({ cohort: null, applicantCount: 0, confirmLabel: '33기' })
    ).toEqual({
      status: 404,
      error: 'not_found',
      message: '삭제하려는 기수를 찾을 수 없습니다.',
    });
  });

  it('지원자가 1명이라도 남아 있으면 확인 문구가 맞아도 409 has_applicants 로 막는다', () => {
    const res = cohortDeleteBlock({
      cohort: { label: '33기' },
      applicantCount: 5,
      confirmLabel: '33기',
    });
    expect(res?.status).toBe(409);
    expect(res?.error).toBe('has_applicants');
    expect(res?.message).toContain('지원자 5명');
  });

  it('확인 기수 명칭이 다르면 400 invalid_confirmation 으로 막는다', () => {
    expect(
      cohortDeleteBlock({ cohort: { label: '33기' }, applicantCount: 0, confirmLabel: '32기' })
    ).toEqual({
      status: 400,
      error: 'invalid_confirmation',
      message: '확인을 위해 기수 명칭을 정확히 입력해 주세요.',
    });
  });

  it('빈 기수이고 기수 명칭이 일치하면 삭제를 허용한다', () => {
    expect(
      cohortDeleteBlock({ cohort: { label: '33기' }, applicantCount: 0, confirmLabel: '33기' })
    ).toBeNull();
  });
});

describe('기수 삭제 실패 응답 파서', () => {
  it('409 has_applicants 응답이면 ❌ 접두사와 폐기 안내 플래그를 반환한다', () => {
    const parsed = parseCohortDeleteFailure(409, {
      error: 'has_applicants',
      message: '지원자 3명이 남아 있어 삭제할 수 없습니다. 데이터 폐기(집계 보존)를 먼저 실행해 주세요.',
    });
    expect(parsed.needsPurge).toBe(true);
    expect(parsed.message.startsWith('❌ ')).toBe(true);
    expect(parsed.message).toContain('지원자 3명');
  });

  it('403 권한 오류는 폐기 안내 없이 서버 메시지를 그대로 표시한다', () => {
    const parsed = parseCohortDeleteFailure(403, {
      error: 'forbidden',
      message: '기수 삭제는 회장단만 할 수 있습니다.',
    });
    expect(parsed.needsPurge).toBe(false);
    expect(parsed.message).toBe('❌ 기수 삭제는 회장단만 할 수 있습니다.');
  });

  it('JSON 본문이 비어 있거나 파싱에 실패해도 HTTP 상태 코드를 포함한 폴백 오류를 만든다', () => {
    const parsed = parseCohortDeleteFailure(500, {});
    expect(parsed.needsPurge).toBe(false);
    expect(parsed.message).toBe('❌ 기수 삭제에 실패했습니다. (HTTP 500)');
  });
});
