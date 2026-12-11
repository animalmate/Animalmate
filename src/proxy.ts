// 요청마다 nonce 를 발급해 CSP 를 붙인다 — script-src 에서 'unsafe-inline' 을 없애기 위한 장치.
//
// 파일 이름: Next 16 이 `middleware` 규약을 `proxy` 로 바꿨다(07-DECISIONS 176). 하는 일은 그대로이고,
// 문서·주석의 "미들웨어"는 이 파일을 가리킨다. 옛 이름으로 되돌리면 빌드 때 deprecated 경고가 난다.
//
// 왜 미들웨어인가(07-DECISIONS 10): 정적 헤더로는 nonce 를 매 요청 새로 만들 수 없다.
// nonce 를 쓰면 Next 하이드레이션 인라인 스크립트에 그 nonce 가 붙고, 브라우저는 nonce 없는
// 스크립트(=주입된 XSS)를 거부한다. 챗봇(1D)이 LLM 이 만든 문자열을 처음으로 화면에 렌더링하므로
// 그 전에 이 방어선을 세운다.
//
// 'strict-dynamic': nonce 로 신뢰된 스크립트가 로드하는 스크립트도 신뢰한다(Next 청크 로딩에 필요).
// 이게 켜지면 script-src 의 호스트 허용목록·'unsafe-inline' 은 지원 브라우저에서 무시되므로,
// 'unsafe-inline' 을 아예 넣지 않는다(= DoD "CSP script-src 에 unsafe-inline 없음").
//
// ⚠ style-src 는 'unsafe-inline' 을 유지한다: React 인라인 style 속성과 Next/styled-jsx 가 만드는
//   <style> 때문이고, 스타일 주입은 스크립트 주입과 달리 위험도가 낮다. 이 한계는 07-DECISIONS 16 에 기록.

import { NextResponse, type NextRequest } from 'next/server';
import { isCrossOriginWrite } from '@/http/csrf';

const FONT_CDN = 'https://cdn.jsdelivr.net'; // Pretendard 폰트(globals.css @import)

// Supabase Storage 오리진. 프로젝트 URL 에서 오리진만 뽑아 쓴다(경로까지는 CSP 가 보지 않는다).
// 세 군데에 쓰인다 — 공고 포스터(img-src), 가이드북 업로드(connect-src), 가이드북 보기(frame-src).
// 값이 없으면 어느 것도 넓히지 않는다.
const SUPABASE_ORIGIN = (() => {
  try {
    return process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL).origin : '';
  } catch {
    return '';
  }
})();

export function proxy(request: NextRequest): NextResponse {
  // 상태를 바꾸는 API 요청은 우리 화면에서 왔을 때만 받는다(CSRF — 이유는 src/http/csrf.ts 머리 주석).
  // 라우트마다 넣으면 하나를 빠뜨리는 순간 구멍이 되므로 모든 API 가 지나는 여기서 한 번에 건다.
  if (
    isCrossOriginWrite({
      method: request.method,
      pathname: request.nextUrl.pathname,
      selfOrigin: request.nextUrl.origin,
      origin: request.headers.get('origin'),
      secFetchSite: request.headers.get('sec-fetch-site'),
    })
  ) {
    return NextResponse.json({ error: 'cross_site_request' }, { status: 403 });
  }

  // Web Crypto(btoa)만 쓴다. proxy 는 Node 런타임에서 돈다(Next 16 — edge 를 고를 수 없다)지만,
  // 런타임에 기대지 않는 표준 API 로 둔다. edge 였던 middleware 시절 코드 그대로다.
  const nonce = btoa(crypto.randomUUID());
  const isProd = process.env.NODE_ENV === 'production';

  // dev(HMR)은 eval 을 쓴다 — 개발에서만 허용하고 배포에서는 뺀다.
  const scriptSrc = [`'self'`, `'nonce-${nonce}'`, `'strict-dynamic'`, ...(isProd ? [] : [`'unsafe-eval'`])].join(' ');

  const csp = [
    `default-src 'self'`,
    `script-src ${scriptSrc}`,
    `style-src 'self' 'unsafe-inline' ${FONT_CDN}`,
    `font-src 'self' data: ${FONT_CDN}`,
    // 모집 공고 포스터는 Supabase Storage 공개 버킷에서 온다(전에는 base64 로 DB 에 넣었다).
    // 이미지 출처를 우리 프로젝트 도메인 하나로만 넓힌다 — 임의 외부 이미지는 계속 막는다.
    // data: 는 남겨 둔다(예전 base64 공고가 남아 있어도 깨지지 않게).
    `img-src 'self' data: blob:${SUPABASE_ORIGIN ? ` ${SUPABASE_ORIGIN}` : ''}`,
    // 가이드북 PDF 는 브라우저가 Storage 로 **직접** 올린다(서명 URL). 그 요청이 나가려면
    // connect-src 에 Storage 오리진이 있어야 한다 — Vercel 함수의 4.5MB 본문 상한 때문에
    // 파일을 우리 서버로 받지 않기로 한 설계의 대가다(src/storage/guidebooks.ts).
    `connect-src 'self'${SUPABASE_ORIGIN ? ` ${SUPABASE_ORIGIN}` : ''}`,
    // 가이드북을 화면 안에서 그대로 보여 주려면 <iframe> 에 Storage 주소를 걸어야 한다.
    // frame-src 를 안 적으면 default-src 'self' 로 떨어져 PDF 가 빈 칸으로 나온다.
    // object-src 는 계속 'none' 이라 <object>/<embed> 로는 못 띄운다(iframe 만 허용).
    `frame-src 'self'${SUPABASE_ORIGIN ? ` ${SUPABASE_ORIGIN}` : ''}`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    `upgrade-insecure-requests`,
  ].join('; ');

  // 요청 헤더에도 실어 보낸다 — Next 가 이 값을 읽어 자기 스크립트에 nonce 를 붙인다.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('content-security-policy', csp);

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set('content-security-policy', csp);
  return res;
}

export const config = {
  // 정적 자산·이미지 최적화·파비콘은 제외(HTML·API 응답에만 적용).
  // `.png` 로 끝나는 경로를 빼는 것은 public 의 그림 때문이다 — **`/api/` 아래는 빼지 않는다.** 빼면 마지막 마디가
  // `x.png` 인 API 요청(예: `/api/flash/x.png`)이 위 출처 검사(CSRF)를 건너뛴다.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.png|(?!api/).*\\.png$).*)'],
};
