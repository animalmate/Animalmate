// 이메일 인증 코드 검증 — 주소 단위 시도 상한(시간·하루)을 함께 다룬다. 가입·로그인 검증 라우트가 같이 쓴다.
//
// 무차별 대입이 노리는 것은 IP 가 아니라 **그 주소의 코드**라 주소로 센다(IP 단위 통은 라우트가 따로 본다).
// 하루 상한에 처음 닿으면 감사 로그에 `[high]` 로 남긴다 — 누군가 그 주소를 계속 두드리고 있다는 신호다.
// 주소 원문은 남기지 않는다(감사 화면을 보는 사람에게 가입 여부가 드러나지 않게). 같은 주소인지만 맞춰 볼 수 있게
// 서버 비밀키 HMAC 앞부분을 남긴다.

import { createHmac } from 'node:crypto';
import type { Db } from '@/db/types';
import { consumeRateLimit, resetRateLimit, RateLimitError, RULES } from '@/http/rate-limit';
import { buildAuditEntry, recordAudit } from './audit';
import { loggableError } from '@/http/error-text';

/** 다른 용도의 HMAC 과 값이 겹치지 않게 하는 도메인 구분자. */
const DOMAIN = 'otp-daily-cap:v1:';

/** 감사 로그에 남길 주소 표식. 같은 주소면 같은 값, 원문은 되돌릴 수 없다. */
export function otpAddressTag(address: string, secret: string): string {
  return createHmac('sha256', secret).update(`${DOMAIN}${address}`).digest('hex').slice(0, 12);
}

/**
 * 검증 1회를 주소의 시간·하루 통에서 소비한다. 넘치면 RateLimitError(429).
 * 주소는 라우트가 모양을 확인하고 정규화한 값이어야 한다.
 */
export async function consumeOtpVerifyBudget(db: Db, address: string, secret: string, now: Date = new Date()): Promise<void> {
  await consumeRateLimit(db, RULES.otpVerifyEmail, address, now);
  try {
    await consumeRateLimit(db, RULES.otpVerifyEmailDay, address, now);
  } catch (e) {
    if (e instanceof RateLimitError && e.count === RULES.otpVerifyEmailDay.max + 1) {
      try {
        await recordAudit(
          db,
          buildAuditEntry({
            actorUserId: null,
            action: 'session.otp_daily_cap',
            targetTable: 'email_codes',
            targetId: null,
            after: { address: otpAddressTag(address, secret), limit: RULES.otpVerifyEmailDay.max },
            severity: 'high',
          })
        );
      } catch (auditError) {
        // 기록을 못 남겼다고 차단을 풀지 않는다 — 429 는 그대로 나간다.
        console.error('[auth] OTP 하루 상한 감사 기록 실패', loggableError(auditError));
      }
    }
    throw e;
  }
}

/** 코드를 맞힌 뒤 그 주소의 두 통을 비운다. 맞힌 사람이 곧 주소 주인이라 남이 쌓은 실패를 지워도 된다. */
export async function resetOtpVerifyBudget(db: Db, address: string): Promise<void> {
  await resetRateLimit(db, RULES.otpVerifyEmail, address);
  await resetRateLimit(db, RULES.otpVerifyEmailDay, address);
}
