// 일시 오류에 다시 거는 fetch — Gemini 임베딩·생성 호출용.
//
// 왜 필요한가(2026-12-01, 07-DECISIONS 179): 규칙 #5 는 외부 API 호출을 "재시도(최대 2회, 지수 백오프)"
// 하라고 하는데, 챗봇의 임베딩·생성 호출에는 재시도가 없었다(가이드북 추출에만 있었다).
// 평가셋을 돌리던 중 Google 쪽 일시 오류(`Authentication backend unavailable`)가 한 번 나왔고,
// 그 질문은 그대로 오류가 됐다 — 다시 돌리니 정상이었다. 이런 순간을 사용자가 보지 않게 한다.
//
// 다시 거는 것: 네트워크 오류(fetch 가 던짐) · 429 · 5xx.
// 다시 걸지 않는 것: 그 밖의 4xx(잘못된 요청·키·모델 ID). 같은 요청을 다시 보내도 같은 답이 온다.
//
// 요청이 **부작용 없는 조회**일 때만 써야 한다. 임베딩과 생성은 같은 요청을 두 번 보내도 상태가
// 바뀌지 않는다. 카페 글쓰기처럼 되돌릴 수 없는 호출에는 쓰지 않는다(중복 게시가 된다).

/** 재시도 전 대기(ms). 길이가 곧 최대 재시도 횟수다 — 규칙 #5 의 "최대 2회". */
export const RETRY_DELAYS_MS = [500, 1500] as const;

/** 다시 걸어 볼 만한 응답인가. */
export function isTransientStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export interface RetryDeps {
  /** 테스트용 주입. 기본은 전역 fetch. */
  fetch?: typeof fetch;
  /** 테스트용 주입. 기본은 실제 대기. */
  sleep?: (ms: number) => Promise<void>;
  delaysMs?: readonly number[];
  /**
   * **시도 한 번**의 제한 시간(ms). 넘기면 그 시도를 끊고 네트워크 오류처럼 다시 건다.
   *
   * 없으면 응답 없이 매달린 호출이 Vercel 함수 한도(300초)까지 사용자를 붙잡는다 — 재시도는
   * "실패가 돌아왔을 때"만 듣기 때문에, 아무것도 돌아오지 않는 고장에는 타임아웃이 따로 있어야 한다.
   * 최악의 총 소요는 `timeoutMs × 3 + 2초` 다.
   */
  timeoutMs?: number;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * 일시 오류면 `delaysMs` 만큼 쉬고 다시 건다. 끝까지 안 되면 **마지막 결과를 그대로** 돌려준다 —
 * 응답이면 그 응답을(호출부가 평소대로 오류 메시지를 읽어 던진다), 네트워크 오류면 그 예외를 던진다.
 * 실패를 삼키지 않는다: 재시도는 성공할 기회를 더 줄 뿐, 실패를 성공으로 바꾸지 않는다.
 */
export async function fetchWithRetry(url: string, init: RequestInit, deps: RetryDeps = {}): Promise<Response> {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? realSleep;
  const delays = deps.delaysMs ?? RETRY_DELAYS_MS;

  for (let attempt = 0; ; attempt++) {
    const last = attempt >= delays.length;
    try {
      // 시도마다 새 타임아웃을 건다(신호는 한 번 터지면 다시 못 쓴다). 호출부가 준 신호가 있으면 둘 중 먼저 터지는 쪽.
      const timeout = deps.timeoutMs ? AbortSignal.timeout(deps.timeoutMs) : undefined;
      const signal = timeout && init.signal ? AbortSignal.any([timeout, init.signal]) : (timeout ?? init.signal ?? undefined);
      const res = await doFetch(url, signal ? { ...init, signal } : init);
      if (last || !isTransientStatus(res.status)) return res;
      // 버리는 응답의 본문을 닫아 연결을 놓아 준다(안 닫으면 다음 시도까지 소켓이 묶인다).
      await res.body?.cancel().catch(() => {});
    } catch (e) {
      if (last) throw e;
    }
    await sleep(delays[attempt]!);
  }
}
