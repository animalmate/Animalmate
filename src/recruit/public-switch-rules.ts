// 기수의 지원자 공개 스위치 2개(면접 일정/링크, 최종 합격 결과) 사이의 관계를 한 곳에서 정한다.
//
// 왜 필요했나: 두 스위치를 독립으로 두었더니 **면접 공개 OFF + 최종 결과 공개 ON** 조합이
// 만들어졌고, 그 상태에서 `visibleLookupResult` 는 최종 결과가 없는 사람(서류 불합격·면접 불참)을
// 전부 `under_review` 로 되돌려 보여줬다. 지원자 화면에는 **이미 끝난 사람에게 "심사 중"** 이
// 떴다 — 조회 화면이 가장 하면 안 되는 거짓말이다.
//
// 규칙은 하나다: **최종 결과를 공개하려면 면접 일정/링크 공개가 켜져 있어야 한다.**
// 최종 결과 공개는 "모집 절차가 끝났다"는 발표이므로, 그 앞 단계(서류 결과·면접 단계)는
// 이미 공개돼 있어야 이야기가 맞는다.
//
// 순수 함수로 분리한 이유: 공개 범위 규칙은 권한 판단과 같은 급이라 단위 테스트로 고정한다
// (CLAUDE.md 코드 컨벤션 — visibility 필터는 단위 테스트 필수). 서버 라우트와 관리 화면 두 곳이
// 같은 함수를 부르므로 한쪽만 고쳐 어긋나는 일이 없다. 화면에서 막는 것은 공개 제어가 아니므로
// (규칙 #6) 최종 판단은 `resolvePublicSwitches` 를 부르는 **서버**가 한다.

export interface PublicSwitches {
  schedulePublic: boolean;
  resultPublic: boolean;
}

export type ResolveResult =
  | { ok: true; next: PublicSwitches }
  | { ok: false; message: string };

/**
 * 화면이 보낼 값을 규칙에 맞게 보정한다 — 최종 결과를 켜면 면접 공개도 함께 켠다.
 *
 * 막다른 골목을 만들지 않으려고 둔다: "면접 공개를 먼저 켜세요" 에러만 돌려주면, 결과를
 * 공개하려던 사람이 두 번 눌러야 한다. 대신 화면은 **함께 켜진다는 사실을 반드시 알린다**
 * (조용히 공개 범위가 넓어지면 안 된다).
 */
export function coercePublicSwitches(s: PublicSwitches): PublicSwitches {
  return s.resultPublic ? { schedulePublic: true, resultPublic: true } : s;
}

/**
 * 최종 결과 공개 중이라 면접 공개를 **끌 수 없는** 상태인가(체크박스 잠금 표시에 쓴다).
 *
 * 면접 공개가 이미 꺼진 채 결과만 켜져 있는 기수(이 규칙이 생기기 전에 저장된 값)는 잠그지
 * 않는다 — 거기서 잠가 버리면 고칠 길(면접 공개 켜기)까지 막혀 지원자 화면이 틀린 채로 남는다.
 */
export function isScheduleSwitchLocked(s: PublicSwitches): boolean {
  return s.resultPublic && s.schedulePublic;
}

/**
 * 현재 값 + 요청한 값 → 실제로 저장할 값. 규칙을 깨면 이유를 담아 거절한다.
 *
 * `undefined` 는 "안 바꿈" 이다(PATCH 의 부분 갱신 의미를 그대로 따른다). 그래서 면접 공개만
 * 끄는 요청도 **현재 결과 공개 값과 합쳐서** 판정한다 — 한 필드만 보면 규칙을 빠져나간다.
 */
export function resolvePublicSwitches(
  before: PublicSwitches,
  requested: { schedulePublic?: boolean; resultPublic?: boolean }
): ResolveResult {
  const next: PublicSwitches = {
    schedulePublic: requested.schedulePublic ?? before.schedulePublic,
    resultPublic: requested.resultPublic ?? before.resultPublic,
  };

  if (next.resultPublic && !next.schedulePublic) {
    // 같은 금지 조합이지만 사람이 하려던 일이 다르다 — 무엇을 하면 되는지로 문장을 나눈다.
    const message = before.resultPublic
      ? '최종 합격 결과를 공개하는 동안에는 면접 일정/링크 공개를 끌 수 없습니다. 면접 공개를 끄면 서류 불합격·면접 불참 지원자에게 "심사 중"으로 잘못 표시됩니다. 최종 결과 공개를 먼저 꺼 주세요.'
      : '최종 합격 결과를 공개하려면 면접 일정/링크 공개도 함께 켜야 합니다. 면접 공개가 꺼져 있으면 서류 불합격·면접 불참 지원자에게 "심사 중"으로 잘못 표시됩니다.';
    return { ok: false, message };
  }

  return { ok: true, next };
}

/**
 * 면접 일정/링크 공개를 **새로 켜려는데** 서류 결과를 정하지 않은 지원자(`received`)가 남아 있으면 막는다.
 *
 * 왜: 합격만 확정하고 불합격 처리를 건너뛰는 일이 흔하다. 그 상태로 공개하면 남은 사람은 결과 조회에서
 * "접수 완료"로만 보이고 결과 안내 메일도 받지 못한다(lookup-visibility·result-mail-rules 의 DOC_DECIDED 밖).
 * 조회에서 `received` 를 불합격으로 바꿔 보여 주지 않는 이유: 공개 뒤 추가 모집으로 새로 접수한 사람이
 * 접수하자마자 "불합격"을 보게 된다. 그래서 결정을 사람이 끝내게 하고, 끝내기 전에는 켜지 못하게 한다.
 *
 * 이미 켜져 있는 동안 새로 들어온 접수(추가 모집)는 막지 않는다 — 켜는 순간만 본다.
 * 막혔을 때 돌려줄 문장을 돌려준다. 막지 않으면 null.
 */
export function scheduleBlockedByUndecided(
  before: PublicSwitches,
  next: PublicSwitches,
  undecidedCount: number
): string | null {
  if (before.schedulePublic || !next.schedulePublic || undecidedCount <= 0) return null;
  return `합격도, 불합격도 되지 않은 지원자가 존재합니다(${undecidedCount}명). '2. 서류 집계·확정'에서 모두 결정한 뒤 켜 주세요.`;
}

/** 최종 결과를 발표하기 전에 정리돼 있어야 하는 사람 수. */
export interface UnfinishedCounts {
  /** 서류 결과가 없다(`received`). */
  received: number;
  /** 서류 합격 뒤 면접 기록이 없다(`doc_pass`) — 면접을 안 봤는데 미참석 표시도 없다. */
  docPass: number;
  /** 면접은 봤는데 최종 확정이 안 됐다(`interview_done`). */
  interviewDone: number;
}

/**
 * 최종 합격 결과 공개를 **새로 켜려는데** 최종 결과가 정해지지 않은 지원자가 남아 있으면 막는다.
 *
 * 발표 뒤 조회 화면에 남는 모습(lookup-visibility):
 *  - `interview_done` → "면접 완료 — 최종 결과가 공개되면 표시" 가 발표 뒤에도 계속 뜬다. 최종 확정을 건너뛴 것.
 *  - `doc_pass`       → "서류 합격 + 면접 안내" 가 그대로 뜬다. 면접을 안 봤는데 미참석 표시를 안 한 것.
 *  - `received`       → "접수 완료" 로만 뜬다(추가 모집 접수를 결정하지 않은 것).
 * 셋 다 최종 결과 안내 메일 대상도 아니다(result-mail-rules FINAL_DECIDED).
 *
 * 막지 않는 사람: `doc_fail`(서류에서 끝남), `interview_noshow`(조회에 "면접 미참석"으로 끝난 모습이 뜬다 —
 * 6번 화면도 "그대로 면접 불참으로 남는다"고 안내한다), `final_*`.
 * 이미 켜져 있는 동안의 변화는 막지 않는다 — 켜는 순간만 본다.
 */
export function resultBlockedByUnfinished(
  before: PublicSwitches,
  next: PublicSwitches,
  counts: UnfinishedCounts
): string | null {
  if (before.resultPublic || !next.resultPublic) return null;
  const parts = [
    counts.interviewDone > 0 ? `면접 완료·최종 확정 전 ${counts.interviewDone}명` : '',
    counts.docPass > 0 ? `면접을 보지 않은 서류 합격자 ${counts.docPass}명` : '',
    counts.received > 0 ? `서류 결과 없음 ${counts.received}명` : '',
  ].filter(Boolean);
  if (parts.length === 0) return null;
  const total = counts.interviewDone + counts.docPass + counts.received;
  return `최종 결과가 정해지지 않은 지원자가 존재합니다(${total}명 — ${parts.join(', ')}). '6. 최종 결정·공개'에서 모두 정리한 뒤 켜 주세요.`;
}
