// 플레이스홀더 치환 — 순수 함수만. 서버(발행 워커)와 클라이언트(예약 수정 미리보기)가 함께 쓰므로
// DB·auth 등 서버 전용 모듈을 import 하지 않는다.
//
// 치환 시점(결정 2026-07-24):
//  - 생성 시: 회차가 정해지는 값(날짜/집합시간/팀장단)만 치환해 본문에 굳힌다.
//  - 발행 직전: {{장소}}{{정원}} 등 남은 키를 event 값으로 치환한다(events 가 유일한 값 저장소).

const PLACEHOLDER_RE = /\{\{\s*([^}\s]+)\s*\}\}/g;

/** 플레이스홀더 치환. 값이 없는 키(또는 프로토타입 속성)는 그대로 둔다(이후 단계에서 채움). */
export function renderTemplate(text: string, vars: Record<string, string>): string {
  return text.replace(PLACEHOLDER_RE, (m, key: string) => (Object.hasOwn(vars, key) ? vars[key]! : m));
}

/**
 * 텍스트에 들어 있는 플레이스홀더 키 목록(등장 순, 중복 제거).
 * 원문에 쓰면 "이 양식이 쓰는 키", 치환된 결과에 쓰면 "값이 없어 남은 키"가 된다.
 */
export function placeholderKeys(...texts: (string | null | undefined)[]): string[] {
  const found = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    for (const m of text.matchAll(PLACEHOLDER_RE)) found.add(m[1]!);
  }
  return [...found];
}
