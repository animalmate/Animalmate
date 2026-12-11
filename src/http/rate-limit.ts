// 레이트 리밋 — 인증 전 엔드포인트(가입/로그인)의 무제한 시도를 막는다.
//
// 막으려는 것:
//  1. 가입코드 오라클 — /api/auth/signup/request 는 가입코드를 먼저 검사하므로, 틀리면 403,
//     맞으면 200/409 로 갈린다. 제한이 없으면 코드를 무제한으로 대입해 볼 수 있다.
//  2. OTP 무차별 대입 — 코드당 5회 제한이 있지만, 60초마다 새 코드를 받으면 시도를 계속 이어갈 수 있다.
//     이메일이 여러 개면 이메일별 쿨다운도 우회된다. IP 단위 상한이 있어야 한다.
//  3. 메일 폭탄 — 남의 이메일로 인증 메일을 반복 발송시키는 괴롭힘.
//  4. 비인증 요청이 매번 DB 를 때리는 것(무료 티어 소진).
//
// 고정 윈도(fixed window) 방식: 경계에서 최대 2배까지 통과할 수 있지만, 여기서 필요한 것은
// 정밀한 셰이핑이 아니라 자동화 차단이므로 충분하다. 카운터는 DB 에 둔다 — 서버리스는
// 인스턴스가 요청마다 바뀔 수 있어 메모리 카운터가 사실상 무력하기 때문.

import { createHash } from 'node:crypto';
import { and, eq, lt, sql } from 'drizzle-orm';
import { rateLimits } from '@/db/schema';
import type { Db, Database } from '@/db/types';
import { loggableError } from './error-text';

export class RateLimitError extends Error {
  readonly status = 429;
  /** @param count 이번 요청까지 센 횟수. `max + 1` 이면 이번이 처음 넘친 요청이다(알림을 한 번만 남길 때 쓴다). */
  constructor(
    readonly retryAfter: number,
    readonly count?: number
  ) {
    super(`rate limited, retry after ${retryAfter}s`);
    this.name = 'RateLimitError';
  }
}

export interface LimitRule {
  /** 보호 대상 이름(버킷). 엔드포인트별로 다르게 준다. */
  bucket: string;
  /** 윈도 길이(초). */
  windowSeconds: number;
  /** 윈도 안에서 허용할 최대 횟수. */
  max: number;
}

/**
 * 이 서비스가 쓰는 규칙.
 * 300명 규모 동아리에서 사람이 정상적으로 쓰는 빈도와는 자릿수가 다르게 잡았다 —
 * 정상 사용자는 걸리지 않고 자동화만 걸리는 지점.
 */
export const RULES = {
  /**
   * 가입 요청 — **한 IP 뒤에 여러 명이 있는 것이 정상**이라는 전제로 잡는다.
   *
   * 동아리 가입은 한자리에 모여서(같은 WiFi) 또는 통신사 CGNAT 를 통해 일어난다 —
   * 실사용 개시일 저녁에 운영진 수십 명이 같은 공인 IP 로 들어오는 것이 정상 경로다.
   * 예전 값(시간당 10)은 11번째 사람부터 최대 1시간 차단이라 **가입 자체를 막는 값**이었다.
   * 여기 남은 목적은 자동화·폭주로부터 DB·메일을 지키는 것뿐이고,
   * 가입코드 대입 방어는 아래 signupCodeFail(실패만 센다)이 따로 맡는다.
   */
  signupRequest: { bucket: 'signup_request', windowSeconds: 3600, max: 60 },
  /**
   * 가입코드 **오답**만 센다 — 코드 오라클(무제한 대입) 방어의 본체.
   *
   * 요청 전체를 세면 정상 가입자와 공격자가 같은 통을 나눠 쓰게 되어, 둘 중 하나를 포기해야 한다.
   * 대입 공격은 정의상 *틀린* 코드를 반복하는 것이므로 **틀린 시도만** 세면 둘 다 만족한다 —
   * 코드를 아는 사람은 아무리 많아도 이 통을 건드리지 않는다.
   *
   * 값을 인원수(30)에 맞춘 이유: 이 통도 IP 단위라 **한자리에 모인 사람들이 나눠 쓴다.**
   * 게다가 오타는 서로 독립적이지 않다 — 코드를 불러 주면 `0`/`O` 처럼 **여러 명이 똑같이**
   * 틀린다. 통이 좁으면 그렇게 다 써 버린 뒤, 정직하게 잘못 친 사람이 "가입코드가 틀렸다" 대신
   * 영문 모를 429 를 본다(정답을 친 사람은 어차피 이 통을 안 쓰므로 계속 통과한다).
   * 대입 방어는 그대로다: 가입코드는 최소 6자 [A-Z0-9](≈22억 가지)라, 시간당 10이든 30이든
   * 무차별 대입에는 똑같이 무의미한 크기다.
   */
  signupCodeFail: { bucket: 'signup_code_fail', windowSeconds: 3600, max: 30 },
  /** 로그인 요청(OTP 발송). 가입과 같은 이유로 IP 를 공유하는 다수를 전제한다. */
  loginRequest: { bucket: 'login_request', windowSeconds: 3600, max: 60 },
  /**
   * OTP 검증 — **IP 단위**는 폭주 차단용으로만 남긴다(공유 IP 뒤 여러 명이 서로를 막지 않게).
   * 무차별 대입의 실제 방어선은 아래 otpVerifyEmail(주소 단위)이다.
   */
  otpVerify: { bucket: 'otp_verify', windowSeconds: 3600, max: 60 },
  /**
   * OTP 검증 — **주소 단위**. 무차별 대입이 노리는 것은 IP 가 아니라 특정 주소의 코드이므로,
   * 대상 주소로 묶어야 IP 를 바꿔 가며 시도하는 경로까지 막힌다.
   * 한 주소가 받을 수 있는 코드 자체가 시간당 5개(mailToAddress)라, 20회면 코드당 4회 —
   * 코드당 5회 제한(otp.ts)과 맞물려 실질 상한이 된다. 10^6 조합에 견줘 무의미한 수준.
   */
  otpVerifyEmail: { bucket: 'otp_verify_email', windowSeconds: 3600, max: 20 },
  /**
   * OTP 검증 — **주소 단위 하루 상한.** 시간 통만 있으면 한 시간마다 다시 열려 하루 480회까지 이어 갈 수 있다.
   * 대입은 사람이 지켜보지 않는 동안 몇 주씩 계속될 수 있어서, 하루 단위로 묶어야 누적 확률이 의미 없는 크기로 남는다
   * (8자리 코드 기준 하루 30회 = 그 주소를 맞힐 확률 0.00003%. 자릿수는 `src/auth/otp-format.ts`).
   * 정상 사용자는 실패만 쌓이고 성공하면 지워지므로 닿을 일이 없다. 처음 넘치면 감사 로그에 `[high]` 로 남는다
   * (`src/auth/otp-attempts.ts`).
   */
  otpVerifyEmailDay: { bucket: 'otp_verify_email_day', windowSeconds: 86400, max: 30 },
  /**
   * 수신 주소 기준 발송 상한(IP 가 아니라 **이메일**로 센다).
   * 가입 응답을 통일한 뒤로는 기가입 주소에도 안내 메일이 나가므로, IP 를 바꿔 가며
   * 특정인의 메일함을 채우는 괴롭힘이 가능해진다. 그 경로를 주소 단위로 막는다.
   * 가입 여부와 무관하게 같은 지점에서 적용해야 리밋 자체가 열거 신호가 되지 않는다.
   */
  mailToAddress: { bucket: 'mail_to_address', windowSeconds: 3600, max: 5 },
  /**
   * F9 신입 모집 비로그인 지원서 제출 — 도배·디도스 방지.
   *
   * 여기도 **한 IP 뒤에 여러 명이 있는 것이 정상**이다(가입과 같은 이유 — 학교 WiFi·통신사 CGNAT).
   * 모집 기간에 지원자가 한 IP 뒤에서 몰리면 예전 값(10분 5회)은 6번째부터 막았고,
   * 그 사람은 **지원 자체를 못 한다**(가입과 달리 되돌아올 이유도 없는 사람이다).
   *
   * 값을 올려도 중복 지원은 늘지 않는다 — 실제 중복 방어는 IP 가 아니라 **이름+전화 덮어쓰기**다.
   * 같은 기수에 같은 사람이 몇 번을 내든 행은 하나로 유지되고 마지막 것만 남는다
   * (`submitApplicant`, 기수 행 FOR UPDATE 로 두 번 누르기 경합까지 막는다).
   * 용량은 이 통이 아니라 필드 길이 상한(자기소개서 칸당 `LIMITS.essay`)과 기수당 지원자 상한(`MAX_APPLICANTS_PER_COHORT`)이 막는다.
   * 여기 남은 목적은 자동화 도배뿐이라, 사람 속도(10분에 30건 = 분당 3건)면 충분히 좁다.
   */
  recruitApply: { bucket: 'recruit_apply', windowSeconds: 600, max: 30 },
  /**
   * F9 재제출 "연락받을 주소가 바뀌었다" 알림 — **지원자 한 명당** 하루 2통.
   *
   * 수신 주소 단위 상한(`mailToAddress`)만으로는 막히지 않는다: 같은 이름·전화로 주소만 매번 바꿔 재제출하면
   * 알림이 매번 **다른** 주소로 나가 주소당 상한이 한 번도 차지 않는다. 그대로면 IP 하나로 시간당 180통이 나가
   * 공용 Gmail 의 하루 한도(인증 코드와 같이 쓴다)를 몇 시간 만에 태운다. 정상 지원자가 하루에 주소를 두 번 넘게
   * 고칠 일은 없다. 식별자는 (기수·이름·전화)의 HMAC — `applicantKey`.
   */
  applicantEmailNotice: { bucket: 'applicant_email_notice', windowSeconds: 86400, max: 2 },
  /**
   * 같은 알림의 **전체** 하루 상한. 이름·전화까지 매번 바꾸는 경우는 지원자 단위 통도 피해 간다 — 그래도
   * 이 알림이 하루에 쓸 수 있는 메일은 여기까지다 — 공용 Gmail 하루 한도(500통)를 건드리지 않을 만큼 작게 잡았다.
   * 넘친 알림은 보내지 않는다(접수는 그대로 되고, 주소가 바뀐 사실은 감사 로그 `[high]` 에 남는다).
   */
  emailChangeNoticeGlobal: { bucket: 'email_change_notice_global', windowSeconds: 86400, max: 50 },
  /**
   * F9 신입 모집 비로그인 지원자 결과 조회 — **총량**(IP 단위). 쏟아지는 요청 자체를 막는다.
   *
   * 여기도 **한 IP 뒤에 여러 명이 있는 것이 정상**이다(79·73 과 같은 뿌리 — 학교 WiFi·기숙사·
   * 통신사 CGNAT). 게다가 이 통은 하필 **발표 직후**에 쓰인다 — 모두가 같은 순간에 확인하는,
   * 한 해에 가장 몰리는 1분이다. 예전 값(분당 5)은 그 1분에 한 IP 뒤 **6번째 사람부터** 막았고,
   * 그 사람은 자기가 뭘 잘못했는지 알 수 없는 429 를 본다.
   *
   * 값을 인원수와 1:1 로 맞추면 모자란다 — 한 사람이 한 번만 누르지 않는다(오타, 새로고침,
   * "혹시 바뀌었나" 다시 보기). 인원(30) × 사람당 2회 = 60 을 바닥으로 잡았다.
   *
   * 올려도 **열거 방어는 그대로다.** 특정인의 전화번호를 맞히려는 시도는 이 통이 아니라
   * 아래 recruitLookupFailIp(IP+이름)·recruitLookupFail(이름) 두 통이 막는다(결정 80·169) — 이 통을
   * 넓히는 것과 무관하다. 여기 남은 목적은 도배 차단뿐이라 분당 60(= 초당 1회)이면 사람이 아닌 것만 걸린다.
   *
   * 윈도를 60초로 **짧게** 유지하는 것도 의도다. 어쩌다 막히더라도 1분 안에 풀린다 —
   * 창을 넓게 잡으면(예: 5분 300회) 한 번 소진했을 때 발표날 저녁에 5분을 기다리게 된다.
   */
  recruitLookup: { bucket: 'recruit_lookup', windowSeconds: 60, max: 60 },
  /**
   * F9 결과 조회 **열거 방지 ①** — 식별자는 **조회하는 곳(IP) + 조회 대상(이름)의 HMAC**이다
   * (2026-10-17, 결정 169. 키 생성은 `src/recruit/lookup-key.ts`).
   *
   * 한 곳에서 한 사람의 번호를 맞혀 보는 반복을 시간당 10회로 끊는다. 대상(이름)만으로 묶던
   * 예전 통(결정 80)은 열거는 잘 막았지만, **남의 이름으로 틀린 번호를 10번 넣는 것만으로 그
   * 사람(과 동명이인 전원)이 1시간 동안 자기 결과를 못 보는** 표적 잠금이 됐다 — 하필 면접 링크를
   * 확인해야 하는 시점이나 발표 직후에. 이제 그렇게 깎이는 것은 **넣은 쪽의 통**뿐이다.
   */
  recruitLookupFailIp: { bucket: 'recruit_lookup_fail_ip', windowSeconds: 3600, max: 10 },
  /**
   * F9 결과 조회 **열거 방지 ②** — 조회 대상(이름)의 HMAC. IP 를 바꿔 가며 한 사람을 노리는
   * 분산 시도를 대상 단위로 모아 막는 **뒷받침 상한**이다(결정 80 의 장점은 여기 남긴다).
   *
   * 값을 ①보다 크게(100) 잡은 이유: 한 IP 는 ①에 막혀 이 통에 최대 10회만 보탤 수 있으므로,
   * 남의 결과 조회를 막으려면 IP 를 10개 넘게 동원해야 한다. 그래도 전화번호(010 뒤 8자리 = 1억
   * 가지)를 맞히기에는 시간당 100회가 무의미한 크기라 열거 방어는 그대로다.
   */
  recruitLookupFail: { bucket: 'recruit_lookup_fail', windowSeconds: 3600, max: 100 },
  /**
   * 번개 신청·쪽지 — **IP 가 아니라 회원 id 로 센다.**
   *
   * 이 경로는 로그인해야만 닿으므로 주체를 정확히 알 수 있다. IP 로 세면 한자리에 모여 쓰는
   * 이 동아리에서(같은 WiFi) 옆 사람이 내 예산을 깎는다 — 다른 통들이 값을 인원수에 맞춰
   * 넓혀야 했던 바로 그 문제인데, 여기서는 애초에 겪을 이유가 없다.
   *
   * 값(분당 20)은 사람이 대화하는 속도의 한참 위다. 막으려는 것은 대화가 아니라 스크립트로
   * 쪽지 표를 부풀리는 일뿐이고, 그것 말고는 이 표에 행을 만들 방법이 없다.
   */
  flashMessage: { bucket: 'flash_message', windowSeconds: 60, max: 20 },
  /**
   * 챗봇 질문 — 번개와 같은 이유로 **회원 id 로 센다.**
   *
   * 일일 쿼터(`src/rag/quota.ts`)는 `chat_logs` 행 수로 세는데, 그 행은 **답변이 끝난 뒤에야**
   * 생긴다(2~15초). 그래서 질문을 동시에 여러 개 띄우면 전부 같은 개수를 보고 통과해 상한을
   * 넘겼고, 답변 도중 실패한 질문은 행이 아예 남지 않아 세어지지도 않았다(2026-10-17 보안 감사).
   * 이 통은 원자적 UPSERT 라 그 틈을 분당 10회로 묶는다 — 쿼터를 넘는 폭은 많아야 그만큼이다.
   * 사람은 답을 읽고 다음 질문을 하므로 분당 10회에 닿을 일이 없다.
   */
  chatbotAsk: { bucket: 'chatbot_ask', windowSeconds: 60, max: 10 },
  /**
   * 가이드북 업로드 — 회원 id 로 센다. 업로드 주소 발급과 등록(=Gemini 로 PDF 읽기)을 같은 통으로 센다.
   * 등록은 파일마다 Gemini 호출이 들어가 챗봇 쿼터 밖에서 비용이 나고, 주소 발급은 저장소(무료 1GB)를 채울 수 있다.
   * 파일 하나 올리는 데 2회를 쓰므로 시간당 10개 — 팀장단이 고쳐 가며 다시 올려도 닿지 않는 값이다.
   */
  guidebookUpload: { bucket: 'guidebook_upload', windowSeconds: 3600, max: 20 },
} as const satisfies Record<string, LimitRule>;

/** 고정 윈도의 시작 시각(윈도 길이로 내림). */
function windowStartOf(now: Date, windowSeconds: number): Date {
  const ms = windowSeconds * 1000;
  return new Date(Math.floor(now.getTime() / ms) * ms);
}

/** 이보다 긴 식별자는 그대로 저장하지 않는다(아래 storedIdentifier). 정상 값(IP·주소·HMAC)은 한참 짧다. */
const MAX_PLAIN_IDENTIFIER = 128;

/**
 * DB 에 저장할 식별자. **정상 값은 그대로 두고**, 비정상 값만 고정 길이 해시로 바꾼다.
 *
 * 왜 필요한가(2026-10-17 보안 감사): 식별자에는 요청 본문의 이메일처럼 **검증 전 값**이 들어온다.
 * NUL 이 섞이거나 기본키 인덱스 한도(약 2.7KB)를 넘으면 INSERT 가 실패하고, 실패하면 아래
 * consumeRateLimit 이 요청을 그냥 통과시킨다(fail-open) — 이상한 값을 보내는 것만으로 리밋을
 * 건너뛰는 길이었다. 해시로 바꾸면 같은 값은 같은 통에 모이고 INSERT 는 실패하지 않는다.
 *
 * 전부 해시하지 않는 이유: 통합 테스트·운영 점검이 식별자 원문(IP, 테스트 접두사)으로 행을
 * 찾아 지운다. 정상 값의 저장 형태를 바꾸면 그 정리가 조용히 빗나간다.
 */
export function storedIdentifier(identifier: string): string {
  let suspicious = identifier.length > MAX_PLAIN_IDENTIFIER;
  for (let i = 0; !suspicious && i < identifier.length; i++) {
    const c = identifier.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) suspicious = true;
  }
  return suspicious ? `sha256:${createHash('sha256').update(identifier).digest('hex')}` : identifier;
}

/**
 * 1회 소비하고 한도 초과면 RateLimitError(429). 원자적 UPSERT 라 동시 요청에도 정확하다.
 * 호출 자체가 실패하면(예: DB 순단) 요청을 막지 않는다 — 리밋은 보조 방어선이고,
 * 이것 때문에 로그인 전체가 멈추는 편이 더 나쁘다.
 */
export async function consumeRateLimit(
  db: Db,
  rule: LimitRule,
  rawIdentifier: string,
  now: Date = new Date()
): Promise<void> {
  const windowStart = windowStartOf(now, rule.windowSeconds);
  const identifier = storedIdentifier(rawIdentifier);
  let count: number;
  try {
    const [row] = await db
      .insert(rateLimits)
      .values({ bucket: rule.bucket, identifier, windowStart, count: 1 })
      .onConflictDoUpdate({
        target: [rateLimits.bucket, rateLimits.identifier, rateLimits.windowStart],
        set: { count: sql`${rateLimits.count} + 1` },
      })
      .returning({ count: rateLimits.count });
    count = row?.count ?? 1;
  } catch (e) {
    console.error('[rate-limit] 카운터 갱신 실패 — 이번 요청은 통과시킨다', loggableError(e));
    return;
  }

  if (count > rule.max) {
    const resetAt = windowStart.getTime() + rule.windowSeconds * 1000;
    throw new RateLimitError(Math.max(1, Math.ceil((resetAt - now.getTime()) / 1000)), count);
  }
}

/** 지난 윈도 행 정리(일일 크론). 지금 윈도는 건드리지 않는다. */
export async function pruneRateLimits(db: Database, now: Date = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - 24 * 3600 * 1000);
  await db.delete(rateLimits).where(lt(rateLimits.windowStart, cutoff));
}

/**
 * 특정 주체의 카운터를 통째로 지운다.
 *
 * ⚠ **그 통을 그 사람 혼자 쓸 때만** 부른다(예: 주소 단위 통 — 코드를 맞힌 사람이 곧 주소 주인이다).
 * 여러 사람이 나눠 쓰는 IP 통에 쓰면, 공격자가 **자기 계정으로 한 번 로그인하는 것만으로** 남의
 * 주소에 쌓은 실패를 지울 수 있다(2026-10-17 보안 감사). 그런 통은 refundRateLimit 을 쓴다.
 */
export async function resetRateLimit(db: Database, rule: LimitRule, identifier: string): Promise<void> {
  try {
    await db
      .delete(rateLimits)
      .where(and(eq(rateLimits.bucket, rule.bucket), eq(rateLimits.identifier, storedIdentifier(identifier))));
  } catch (e) {
    console.error('[rate-limit] 카운터 초기화 실패', loggableError(e));
  }
}

/**
 * 방금 소비한 **1회만** 되돌린다(지금 윈도). 성공한 시도를 공유 통에서 빼 주는 용도다.
 *
 * 공유 IP 뒤 수십 명이 한꺼번에 로그인해도 성공한 사람은 통을 깎지 않고, 실패만 남는다.
 * resetRateLimit 과 달리 **남이 쌓은 실패는 그대로 둔다** — 성공 한 번으로 지울 수 있는 것은
 * 자기 몫 1회뿐이다. 윈도가 바뀐 뒤라면 되돌릴 행이 없어 아무 일도 하지 않는다.
 */
export async function refundRateLimit(
  db: Database,
  rule: LimitRule,
  identifier: string,
  now: Date = new Date()
): Promise<void> {
  try {
    await db
      .update(rateLimits)
      .set({ count: sql`greatest(${rateLimits.count} - 1, 0)` })
      .where(
        and(
          eq(rateLimits.bucket, rule.bucket),
          eq(rateLimits.identifier, storedIdentifier(identifier)),
          eq(rateLimits.windowStart, windowStartOf(now, rule.windowSeconds))
        )
      );
  } catch (e) {
    console.error('[rate-limit] 카운터 되돌리기 실패', loggableError(e));
  }
}

/**
 * 요청자 IP. Vercel 이 직접 넣는 헤더를 먼저 본다 —
 * `x-forwarded-for` 는 클라이언트가 위조해 보낼 수 있어 단독으로는 신뢰하지 않는다.
 * 아무 것도 없으면 'unknown' 으로 묶는다(로컬 개발 등. 묶여도 리밋은 동작한다).
 */
export function clientIp(headers: Headers): string {
  const vercel = headers.get('x-vercel-forwarded-for');
  if (vercel) return vercel.split(',')[0]!.trim();
  const real = headers.get('x-real-ip');
  if (real) return real.trim();
  const xff = headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0]!.trim();
  return 'unknown';
}
