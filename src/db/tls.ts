// DB 연결 TLS — 순수 모듈(의존성 없음). 앱·테스트·drizzle-kit 설정이 함께 쓴다.
//
// 연결 문자열이 아니라 **코드가** TLS 를 강제한다. 주소는 Vercel·Actions 시크릿·Dependabot 시크릿·`.env`·
// 인수인계 사본 다섯 곳에 따로 있어서, 주소에 `sslmode` 를 붙이는 방식은 한 곳만 빠져도 조용히 평문이 된다.
// postgres.js 의 기본값은 TLS 를 쓰지 않는다(`ssl: false`).
//
// `require` 는 암호화만 하고 서버 인증서는 검증하지 않는다. `verify-full` 은 Supabase CA 가 시스템 인증서
// 저장소에 없어 그대로는 붙지 않고, CA 를 리포에 고정하면 Supabase 가 CA 를 바꾸는 날 관리자 없이
// 서비스가 멈춘다. 평문 연결 자체는 Supabase 의 "SSL 강제" 설정이 서버 쪽에서 막는다.

export const PG_SSL = 'require' as const;

/**
 * 연결 문자열에 `sslmode=require` 를 붙인다. 이미 `sslmode`·`ssl` 이 있으면 그대로 둔다.
 * drizzle-kit 처럼 연결 옵션을 따로 넘길 수 없고 주소만 받는 곳에서 쓴다.
 * 빈 값은 그대로 돌려준다 — "설정이 없다"는 오류는 원래 그 값을 읽는 쪽이 낸다.
 */
export function withTls(url: string): string {
  if (!url) return url;
  const q = url.indexOf('?');
  const query = q === -1 ? '' : url.slice(q + 1);
  if (query.split('&').some((p) => /^(sslmode|ssl)=/i.test(p))) return url;
  return `${url}${q === -1 ? '?' : '&'}sslmode=${PG_SSL}`;
}
