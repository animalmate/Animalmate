// Supabase REST(Storage·Data API)에 API 키를 싣는 헤더. 순수 함수 — 서버·테스트 양쪽에서 쓴다.
//
// 키가 두 종류다(2026-12-01, 07-DECISIONS 185):
//   - 옛 키(`anon`·`service_role`): **JWT** 다. `apikey` 와 `Authorization: Bearer` 양쪽에 싣는 것이 관례였다.
//   - 새 키(`sb_publishable_…`·`sb_secret_…`): JWT 가 **아니다.** Supabase 문서는 "apikey 헤더로만 보내라 —
//     Authorization 에 실으면 JWT 로 검증하려는 쪽에서 실패한다"고 적는다.
//
// 2026-12-01 실측으로는 새 키를 양쪽에 다 실어도 Storage·Data API 가 받아 준다. 그래도 문서가 정한 쪽으로
// 맞춘다 — "지금은 받아 준다"는 약속이 아니고, 옛 키 지원이 끝나는 2027년 초 이후에 조용히 바뀔 수 있다.
// 옛 키 모양은 그대로 받는다. 전환 중에 환경마다 값이 다를 수 있어서다(로컬은 새 키, Vercel 은 아직 옛 키).

/** 새 형식 키인가(`sb_` 로 시작한다 — JWT 는 `eyJ` 로 시작한다). */
export function isNewSupabaseKey(key: string): boolean {
  return key.startsWith('sb_');
}

/** 요청에 실을 인증 헤더. 새 키는 `apikey` 하나, 옛 키는 `apikey` + `Authorization`. */
export function supabaseAuthHeaders(key: string): Record<string, string> {
  return isNewSupabaseKey(key) ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}
