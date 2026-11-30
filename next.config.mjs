// 보안 헤더 — 모든 응답에 공통 적용(정적 헤더). nonce 가 필요한 CSP 는 proxy 가 담당한다
// (src/proxy.ts — 요청마다 nonce 발급. Next 16 전에는 middleware.ts 였다). CSP 를 여기 두면 nonce 를
// 매 요청 새로 만들 수 없다.
//
// 여기 남는 헤더들은 nonce 와 무관하고 정적 자산에도 붙어야 하므로 next.config 에 둔다.
// X-Frame-Options: 클릭재킹 차단(회장단 화면을 iframe 에 실어 대신 클릭시키는 공격). CSP frame-ancestors
// 와 이중으로 건다 — 구형 브라우저는 CSP 를 무시할 수 있어서.
const SECURITY_HEADERS = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  // HTTPS 강제(Vercel 도 붙이지만 커스텀 도메인·프록시에서도 보장되도록 명시).
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // 품질 게이트는 CI 에서 typecheck + vitest + lint 로 강제한다(eslint.config.mjs 참고).
  // 예전에는 여기에 `eslint: { ignoreDuringBuilds: true }` 가 있었다 — Next 16 부터 빌드가 lint 를
  // 돌리지 않고 그 키 자체가 없어져서 지웠다(남겨 두면 "Unrecognized key" 경고가 난다).
  // service role / DB 접근은 서버 전용. 브라우저 번들에 서버 시크릿이 새지 않도록
  // NEXT_PUBLIC_ 접두사 없는 환경변수는 서버에서만 읽는다(02-TECH-STACK §4).
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
