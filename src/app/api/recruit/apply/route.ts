import { NextResponse } from 'next/server';
import { db } from '@/db/client';
import { clientIp, consumeRateLimit, RateLimitError, RULES } from '@/http/rate-limit';
import { getPublicNoticeCohort } from '@/recruit/cohorts';
import { submitApplicant, SubmissionRejectedError } from '@/recruit/applicants';
import { recordAudit, buildAuditEntry } from '@/auth/audit';
import { defaultMailer } from '@/auth/mailer';
import { notifyApplicantEmailChanged } from '@/recruit/email-change-notice';
import { internalError } from '@/http/errors';
import { checkLength, InputTooLongError, LIMITS } from '@/http/input';
import { isValidEmail } from '@/lib/email';
import { isValidPhone } from '@/lib/phone';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 저장 시점에 HTML 이스케이프하지 않는다.
// 화면은 전부 React 가 텍스트로 렌더하고(dangerouslySetInnerHTML 미사용) 원본이 필요한 곳도
// 있어서(CSV export, 심사 화면의 자기소개서 원문), 저장 단계에서 escapeHtml 을 걸면 "김&박" 이
// "김&amp;박" 으로 굳어 이중 이스케이프로 보인다. 이스케이프는 HTML 로 나가는 경로
// (네이버 카페 글쓰기)에서만 한다.
function clean(text?: unknown): string | null {
  if (text == null) return null;
  const s = String(text).trim();
  return s === '' ? null : s;
}

/** 공개 접수 폼이라 길이 상한이 없으면 누구나 수 MB 를 밀어 넣을 수 있다(무료 티어 소진). */
function checkApplicantLengths(f: Record<string, string | null>): void {
  checkLength('이름', f.name, LIMITS.name);
  checkLength('전화번호', f.phone, LIMITS.phone);
  checkLength('이메일', f.email, LIMITS.email);
  for (const key of ['gender', 'birthDate', 'school', 'department', 'applyRoute', 'expectedFrequency', 'wishTeam1', 'wishTeam2', 'nearStation', 'otAttend', 'remoteInterviewWish']) {
    checkLength(key, f[key] ?? null, LIMITS.name);
  }
  checkLength('다른 대외활동', f.otherActivities, LIMITS.purpose);
  checkLength('영문 이름', f.englishName, LIMITS.name);
  checkLength('가치관 주제', f.essayValuesTopic, LIMITS.name);
  checkLength('자기소개', f.essayIntro, LIMITS.essay);
  checkLength('가치관', f.essayValues, LIMITS.essay);
}

export async function POST(req: Request): Promise<Response> {
  const ip = clientIp(req.headers);

  try {
    await consumeRateLimit(db, RULES.recruitApply, ip);
  } catch (e) {
    if (e instanceof RateLimitError) {
      return NextResponse.json(
        { error: 'rate_limited', retryAfter: e.retryAfter, message: '지원서 제출 시도 횟수가 초과되었습니다. 잠시 후 다시 시도해 주세요.' },
        { status: 429, headers: { 'Retry-After': String(e.retryAfter) } }
      );
    }
    throw e;
  }

  try {
    const body = await req.json();

    // 개인정보 수집·이용 동의 없이는 접수하지 않는다. 지원자는 비부원이고 자기소개서까지 받으므로
    // 동의가 곧 수집 근거다. 화면에서 버튼을 잠그는 것은 검증이 아니다(규칙 #6).
    if (body.privacyConsent !== true) {
      return NextResponse.json(
        { error: 'consent_required', message: '개인정보 수집·이용에 동의해야 지원서를 제출할 수 있습니다.' },
        { status: 400 }
      );
    }

    // 접수하는 기수는 **공개 화면이 보여 주는 그 기수**(공고 본문이 채워진 최신 기수) 하나뿐이다.
    // 요청 본문의 기수를 그대로 믿으면 공고도 없는 준비 중 기수나, 마감 스위치를 켜지 않은 지난 기수에 지원서가 들어간다.
    // 본문의 기수는 화면이 본 기수와 같은지만 확인한다(그 사이 공고가 바뀌었으면 새로고침하게).
    const cohort = await getPublicNoticeCohort();
    if (!cohort) return NextResponse.json({ error: 'no_cohort', message: '현재 진행 중인 신입 모집 기수가 없습니다.' }, { status: 400 });
    const requested = String(body.cohortId ?? '').trim();
    if (requested && requested !== cohort.id) {
      return NextResponse.json(
        { error: 'cohort_changed', message: '지금 접수 중인 기수가 아닙니다. 페이지를 새로고침한 뒤 다시 제출해 주세요.' },
        { status: 400 }
      );
    }
    const cohortId = cohort.id;

    if (cohort.isClosed) {
      return NextResponse.json(
        { error: 'closed', message: '해당 기수의 신입 모집이 마감되었습니다.' },
        { status: 400 }
      );
    }

    // 폐기된 기수는 지원자 데이터가 이미 삭제된 상태다. 여기에 새 지원서가 들어가면
    // 아무도 보지 않는 곳에 남는다(마감 스위치와 별개라 isClosed 검사만으로는 막히지 않는다).
    if (cohort.archivedStats) {
      return NextResponse.json(
        { error: 'closed', message: '해당 기수의 신입 모집이 종료되었습니다.' },
        { status: 400 }
      );
    }

    const fields = {
      name: clean(body.name),
      phone: clean(body.phone),
      gender: clean(body.gender),
      birthDate: clean(body.birthDate),
      school: clean(body.school),
      department: clean(body.department),
      email: clean(body.email),
      applyRoute: clean(body.applyRoute),
      otherActivities: clean(body.otherActivities),
      expectedFrequency: clean(body.expectedFrequency),
      wishTeam1: clean(body.wishTeam1),
      wishTeam2: clean(body.wishTeam2),
      nearStation: clean(body.nearStation),
      otAttend: clean(body.otAttend),
      remoteInterviewWish: clean(body.remoteInterviewWish),
      essayIntro: clean(body.essayIntro),
      essayValues: clean(body.essayValues),
      essayValuesTopic: clean(body.essayValuesTopic),
      englishName: clean(body.englishName),
    };

    if (!fields.name || !fields.phone) {
      return NextResponse.json({ error: 'missing_required', message: '이름과 전화번호는 필수 입력 항목입니다.' }, { status: 400 });
    }
    checkApplicantLengths(fields);
    if (!isValidPhone(fields.phone)) {
      return NextResponse.json(
        { error: 'bad_phone', message: '전화번호 형식이 올바르지 않습니다. 0으로 시작하는 9~11자리 숫자만 입력해 주세요.' },
        { status: 400 }
      );
    }

    // 이메일은 **결과 안내 메일이 실제로 나가는 주소**다. 길이만 재고 넘기면 콤마로 이어 붙인
    // 다중 수신자나 개행이 그대로 저장돼, 나중에 nodemailer 의 `to` 로 들어간다(src/lib/email.ts).
    // 화면의 `type="email"` 은 검증이 아니다(규칙 #6) — 비로그인 공개 폼이라 특히 그렇다.
    // 빈 값은 통과시킨다: 지원서 양식에서 이메일 문항을 끈 기수가 있다(결정 146).
    if (fields.email && !isValidEmail(fields.email)) {
      return NextResponse.json(
        { error: 'bad_email', message: '이메일 주소 형식이 올바르지 않습니다. 주소 하나만 적어 주세요.' },
        { status: 400 }
      );
    }

    // 같은 기수에 같은 사람(이름+전화)이 다시 내면 **마지막 지원서만 남긴다** — 새 행을 만들지 않고
    // 제자리에서 갈아 끼운다(면접 배정·점수·메모가 지원자 id 를 물고 있다. submitApplicant 주석).
    const outcome = await submitApplicant({
      cohortId,
      ...fields,
      name: fields.name,
      phone: fields.phone,
    });

    if (!outcome) {
      return NextResponse.json({ error: 'create_failed', message: '지원서 저장 중 오류가 발생했습니다.' }, { status: 500 });
    }

    if (outcome.replaced) {
      // **내용은 남기지 않는다.** 자기소개서·연락처는 PII 라 기수 파기(`recruit/purge`)로 지워져야
      // 하는데, audit_logs 는 그 파기 범위 밖이다. 여기 본문을 복사하면 파기해도 사본이 남는다.
      // 남길 값은 "언제 누구 지원서가 갈렸는가"뿐이다(갈아 끼우는 것은 접수 상태·채점 전 지원서뿐이다 — 결정 194).
      // 지원자는 로그인하지 않으므로 actorUserId 는 null(= 공개 폼 본인 제출)이다.
      await recordAudit(
        db,
        buildAuditEntry({
          actorUserId: null,
          action: 'recruit.applicant.resubmit',
          targetTable: 'recruit_applicants',
          targetId: outcome.applicantId,
          // 주소 자체는 싣지 않는다(위 주석 — PII 는 파기 범위 밖으로 나가면 안 된다).
          // **바뀌었다는 사실만** 남긴다. 결과 안내 메일이 갈 곳이 달라진 것이라 운영진이 알아야 한다.
          after: { cohortId, emailChanged: outcome.replacedEmail !== null },
          // 연락받을 주소가 바뀐 것은 눈에 띄어야 한다.
          ...(outcome.replacedEmail ? { severity: 'high' as const } : {}),
        })
      );

      // 주소가 바뀌었으면 **직전 주소로** 알린다(mailer.ts applicantEmailChangedMail 주석). 상한(지원자당·전체·수신 주소당)은
      // 그 함수가 보고, 알림을 못 보내도 접수는 성공으로 끝낸다 — 알림을 못 보낸 것이 지원자 잘못은 아니다.
      if (outcome.replacedEmail) {
        await notifyApplicantEmailChanged(
          db,
          { mailer: defaultMailer(), secret: process.env.SESSION_SECRET ?? '' },
          { cohortId, name: fields.name, phone: fields.phone, previousEmail: outcome.replacedEmail }
        );
      }
    }

    // 내부 id 는 내보내지 않는다 — 화면이 쓰지 않고, 이름+전화만으로 남의 지원서 id 를 캐는 통로가 된다.
    // `replaced` 는 남긴다: 앞서 낸 것이 대체됐다고 지원자에게 말해야 한다(결정 144).
    return NextResponse.json({ ok: true, replaced: outcome.replaced });
  } catch (e) {
    if (e instanceof InputTooLongError) {
      return NextResponse.json({ error: 'too_long', message: e.message }, { status: 400 });
    }
    if (e instanceof SubmissionRejectedError && e.reason === 'full') {
      return NextResponse.json(
        { error: 'cohort_full', message: '이번 기수의 접수 인원이 가득 찼습니다. 운영진에게 문의해 주세요.' },
        { status: 400 }
      );
    }
    if (e instanceof SubmissionRejectedError) {
      return NextResponse.json(
        e.reason === 'decided'
          ? {
              error: 'already_reviewed',
              message: '이미 심사가 진행된 지원서는 다시 제출해 고칠 수 없습니다. 수정이 필요하면 운영진에게 문의해 주세요.',
            }
          : { error: 'closed', message: '해당 기수의 신입 모집이 마감되었습니다.' },
        { status: e.reason === 'decided' ? 409 : 400 }
      );
    }
    return internalError('recruit/apply POST', e);
  }
}
