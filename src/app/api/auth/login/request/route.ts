import { NextResponse } from 'next/server';
import { db } from '@/db/client';
import { requestLogin } from '@/auth/auth-service';
import { defaultMailer } from '@/auth/mailer';
import { authErrorResponse, requireSecret } from '@/auth/route-helpers';
import { consumeRateLimit, clientIp, RULES } from '@/http/rate-limit';
import { LIMITS, checkLength } from '@/http/input';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 로그인 1단계: 이메일 → OTP 발송. 가입되지 않은 주소는 404 not_registered(화면이 팝업으로 알린다).
export async function POST(req: Request): Promise<Response> {
  try {
    // IP 단위 상한. 이메일별 60초 쿨다운(otp.ts)만으로는 이메일을 바꿔 가며 메일을 퍼붓는 것을 못 막는다.
    await consumeRateLimit(db, RULES.loginRequest, clientIp(req.headers));
    const { email } = await req.json();
    checkLength('이메일', String(email ?? ''), LIMITS.email);
    // 가입 요청과 같은 버킷 — 두 엔드포인트를 번갈아 써서 한 주소에 메일을 두 배로 보낼 수 없게.
    await consumeRateLimit(db, RULES.mailToAddress, String(email ?? '').trim().toLowerCase());
    await requestLogin(db, { email }, { secret: requireSecret(), mailer: defaultMailer() });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return authErrorResponse(e);
  }
}
