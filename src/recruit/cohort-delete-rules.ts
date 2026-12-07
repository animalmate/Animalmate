// 기수 삭제 판정·오류 해석 규칙(순수). cohorts.ts / route.ts 는 db/client 를 import 하므로
// DB 연결 없는 단위 테스트에서 그대로 검증할 수 있도록 분리한다(purge-rules.ts 와 같은 패턴).

export type CohortDeleteRejection =
  | { status: 404; error: 'not_found'; message: string }
  | { status: 409; error: 'has_applicants'; message: string }
  | { status: 400; error: 'invalid_confirmation'; message: string };

/**
 * 기수 삭제 요청을 막아야 하면 거절 응답 정보를 돌려준다. 허용하면 null.
 *
 * 지원자가 남아 있는 기수는 /api/recruit/cohorts/[id] DELETE 로 지울 수 없다 —
 * 익명 집계(archived_stats)를 남기는 /api/recruit/purge 를 먼저 거쳐야 한다(09-RECRUIT-DESIGN §8).
 */
export function cohortDeleteBlock(input: {
  cohort: { label: string } | null | undefined;
  applicantCount: number;
  confirmLabel: string | null;
}): CohortDeleteRejection | null {
  if (!input.cohort) {
    return {
      status: 404,
      error: 'not_found',
      message: '삭제하려는 기수를 찾을 수 없습니다.',
    };
  }
  if (input.applicantCount > 0) {
    return {
      status: 409,
      error: 'has_applicants',
      message: `지원자 ${input.applicantCount}명이 남아 있어 삭제할 수 없습니다. 데이터 폐기(집계 보존)를 먼저 실행해 주세요.`,
    };
  }
  if (input.confirmLabel !== input.cohort.label) {
    return {
      status: 400,
      error: 'invalid_confirmation',
      message: '확인을 위해 기수 명칭을 정확히 입력해 주세요.',
    };
  }
  return null;
}

/**
 * DELETE /api/recruit/cohorts/[id] 실패 응답을 모달 표시용 메시지와 후속 안내 여부로 정규화한다.
 * StatusMessage 는 `❌` 접두사로 실패 배너를 구분하므로 항상 실패 접두사가 붙도록 맞춘다.
 */
export function parseCohortDeleteFailure(
  status: number,
  body: { error?: unknown; message?: unknown } | null | undefined
): { message: string; needsPurge: boolean } {
  const errorCode = typeof body?.error === 'string' ? body.error.trim() : '';
  const serverMessage = typeof body?.message === 'string' ? body.message.trim() : '';
  const raw = serverMessage || errorCode || `기수 삭제에 실패했습니다. (HTTP ${status})`;
  const message = /^\s*(❌|⚠️?|🚨|🛑)/.test(raw) ? raw : `❌ ${raw}`;
  return {
    message,
    needsPurge: errorCode === 'has_applicants',
  };
}
