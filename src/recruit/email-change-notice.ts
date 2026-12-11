// 지원서 재제출로 연락받을 주소가 바뀌었을 때 **직전 주소로** 보내는 알림.
//
// 지원 폼은 비로그인이고 신원 확인이 이름+전화뿐이라, 둘을 아는 사람이 재제출로 주소를 갈아 끼우면 결과 안내가
// 그 사람에게 간다. 오타 수정과 구분할 수 없어 막지 않는 대신 본인이 알게 한다(mailer.ts applicantEmailChangedMail).
// 이 알림 자체가 메일 폭탄·공용 Gmail 한도 소진의 도구가 되지 않게 상한 세 개를 차례로 본다:
//   ① 지원자 한 명당 하루(applicantEmailNotice) ② 이 알림 전체 하루(emailChangeNoticeGlobal) ③ 수신 주소당(mailToAddress).
// 상한에 걸리면 보내지 않고 끝낸다 — 알림을 못 보낸 것 때문에 접수가 실패하면 안 된다.

import type { Db } from '@/db/types';
import { consumeRateLimit, RateLimitError, RULES } from '@/http/rate-limit';
import { applicantEmailChangedMail, type Mailer } from '@/auth/mailer';
import { isValidEmail, normalizeEmail } from '@/lib/email';
import { applicantKey } from './lookup-key';
import { loggableError } from '@/http/error-text';

export type EmailChangeNoticeResult = 'sent' | 'skipped_invalid' | 'skipped_limit' | 'failed';

export async function notifyApplicantEmailChanged(
  db: Db,
  deps: { mailer: Mailer; secret: string; now?: Date },
  input: { cohortId: string; name: string; phone: string; previousEmail: string }
): Promise<EmailChangeNoticeResult> {
  // 예전에 저장된 행에는 주소가 아닌 값이 있을 수 있다(형식 검사 이전). 보낼 수 없는 곳에 보내지 않는다.
  if (!isValidEmail(input.previousEmail)) return 'skipped_invalid';
  const now = deps.now ?? new Date();
  try {
    await consumeRateLimit(db, RULES.applicantEmailNotice, applicantKey(input.cohortId, input.name, input.phone, deps.secret), now);
    await consumeRateLimit(db, RULES.emailChangeNoticeGlobal, 'global', now);
    await consumeRateLimit(db, RULES.mailToAddress, normalizeEmail(input.previousEmail), now);
  } catch (e) {
    if (e instanceof RateLimitError) return 'skipped_limit';
    console.error('[recruit/apply] 이메일 변경 알림 상한 확인 실패(접수는 계속)', loggableError(e));
    return 'failed';
  }
  try {
    await deps.mailer.send(applicantEmailChangedMail(input.previousEmail));
    return 'sent';
  } catch (e) {
    console.error('[recruit/apply] 이메일 변경 알림 발송 실패(접수는 계속)', loggableError(e));
    return 'failed';
  }
}
