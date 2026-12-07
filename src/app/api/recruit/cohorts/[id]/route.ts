import { NextResponse } from 'next/server';
import { getCurrentActor } from '@/auth/current-user';
import { canEditRecruitNotice, isPrivileged, isStaffPlus } from '@/auth/permissions';
import { deleteCohort, getCohortById, updateCohortPublicSwitches } from '@/recruit/cohorts';
import { cohortDeleteBlock } from '@/recruit/cohort-delete-rules';
import { countApplicantsByStatus, listApplicantIdsByCohort } from '@/recruit/applicants';
import { resolvePublicSwitches, resultBlockedByUnfinished, scheduleBlockedByUndecided } from '@/recruit/public-switch-rules';
import { internalError } from '@/http/errors';
import { recordAudit, buildAuditEntry } from '@/auth/audit';
import { db } from '@/db/client';
import { deleteNoticeImageByUrl } from '@/storage/notice-images';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const actor = await getCurrentActor();
  if (!actor || !actor.membershipActive) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!isStaffPlus(actor.role)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const { id } = await context.params;
  const cohort = await getCohortById(id);
  if (!cohort) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  return NextResponse.json({ cohort });
}

// 공개 스위치(면접 일정·최종 결과) 조작 = recruit.notice → 회장단 + 공고 편집 권한이 켜진 팀
// (2026-08-25, 결정 141 — 사용자 지시로 회장단 전용에서 넓혔다).
//
// ⚠ 이 라우트에서 **가장 무거운 것이 resultPublic 이다**: 켜는 순간 지원자가 /recruit 조회에서
//   합격 여부를 보고, 되돌려도 이미 본 사람은 되돌릴 수 없다. 그래서 아래 audit 는 severity=high
//   이고, 이 값만은 누가 언제 켰는지가 반드시 남아야 한다.
//   **합격 여부를 정하는 것 자체는 여전히 회장단이다**(bulk_status·최종 확정은 recruit.manage).
//   여기서 여는 것은 "이미 회장단이 확정한 결과를 지원자에게 보여줄지"뿐이다.
export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const actor = await getCurrentActor();
  if (!actor || !actor.membershipActive) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!canEditRecruitNotice(actor)) {
    return NextResponse.json(
      { error: 'forbidden', message: '공개 설정은 회장단과 공고 편집 권한이 있는 팀만 변경할 수 있습니다.' },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  try {
    const body = await req.json();
    const before = await getCohortById(id);
    if (!before) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    // 두 스위치는 독립이 아니다 — 최종 결과를 공개하려면 면접 공개가 켜져 있어야 한다.
    // 어긋나면 결과가 없는 지원자(서류 불합격·면접 불참)가 조회 화면에서 "심사 중"으로 보인다.
    // 화면에서도 막지만 판단은 여기서 끝낸다(규칙 #6).
    const resolved = resolvePublicSwitches(
      { schedulePublic: before.schedulePublic, resultPublic: before.resultPublic },
      {
        schedulePublic: typeof body.schedulePublic === 'boolean' ? body.schedulePublic : undefined,
        resultPublic: typeof body.resultPublic === 'boolean' ? body.resultPublic : undefined,
      }
    );
    if (!resolved.ok) {
      return NextResponse.json({ error: 'invalid_switch_combination', message: resolved.message }, { status: 409 });
    }

    // 공개를 새로 켤 때, 그 단계의 결과가 정해지지 않은 지원자가 남아 있으면 막는다 — 그 사람들은 조회에서
    // 끝나지 않은 모습("접수 완료"·"면접 완료 — 결과 대기")으로 남고 결과 메일도 못 받는다.
    //  - 면접 일정 공개: 합격도 불합격도 아닌 사람(received) → 2번 서류 집계에서 결정
    //  - 최종 결과 공개: 최종 확정 전(interview_done)·면접 안 본 서류 합격자(doc_pass)·received → 6번에서 정리
    const beforeSwitches = { schedulePublic: before.schedulePublic, resultPublic: before.resultPublic };
    const turningOn =
      (!before.schedulePublic && resolved.next.schedulePublic) || (!before.resultPublic && resolved.next.resultPublic);
    const counts = turningOn ? await countApplicantsByStatus(id) : {};
    const scheduleBlock = scheduleBlockedByUndecided(beforeSwitches, resolved.next, counts.received ?? 0);
    if (scheduleBlock) {
      return NextResponse.json({ error: 'undecided_applicants', message: scheduleBlock }, { status: 409 });
    }
    const resultBlock = resultBlockedByUnfinished(beforeSwitches, resolved.next, {
      received: counts.received ?? 0,
      docPass: counts.doc_pass ?? 0,
      interviewDone: counts.interview_done ?? 0,
    });
    if (resultBlock) {
      return NextResponse.json({ error: 'unfinished_applicants', message: resultBlock }, { status: 409 });
    }

    const updated = await updateCohortPublicSwitches(id, resolved.next);

    // 결과 공개 전환은 지원자에게 즉시 보이는 되돌리기 어려운 결정 — 항상 audit(규칙 #4).
    await recordAudit(
      db,
      buildAuditEntry({
        actorUserId: actor.userId,
        action: 'recruit.cohort.publicSwitch',
        targetTable: 'recruit_cohorts',
        targetId: id,
        before: { schedulePublic: before.schedulePublic, resultPublic: before.resultPublic },
        after: { schedulePublic: updated?.schedulePublic, resultPublic: updated?.resultPublic },
        severity: 'high',
      })
    );

    return NextResponse.json({ cohort: updated });
  } catch (e) {
    return internalError('recruit/cohorts PATCH', e);
  }
}

// 기수 삭제는 하위 지원자·점수·메모까지 cascade 로 지운다(복구 불가).
// 지원자가 남아 있으면 여기서 지우지 않는다 — 익명 집계(archived_stats)를 남기는
// 폐기 절차 `/api/recruit/purge` 를 반드시 거치게 한다(09-RECRUIT-DESIGN §8).
// 여기서 허용하는 것은 "빈 기수(잘못 만든 기수) 정리"뿐이다.
export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const actor = await getCurrentActor();
  if (!actor || !actor.membershipActive) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  // 삭제는 **생성과 짝이 아니다** — 회장단 전용이다(07-DECISIONS 140, 사용자 결정).
  // 홍보팀에게 여는 것은 기수 **생성**뿐이다(공고를 쓰려면 담을 기수가 먼저 있어야 하니까).
  // 삭제는 아래 두 그물(지원자 0명 + 명칭 재입력)을 통과하면 되돌릴 수 없고, 잘못 만든 기수를
  // 치우는 일은 급하지 않다. 공고를 쓰다 실수로 지우는 쪽이 훨씬 비싸다.
  if (!isPrivileged(actor.role)) {
    return NextResponse.json({ error: 'forbidden', message: '기수 삭제는 회장단만 할 수 있습니다.' }, { status: 403 });
  }

  const { id } = await context.params;
  try {
    const cohort = await getCohortById(id);
    const applicantIds = cohort ? await listApplicantIdsByCohort(id) : [];
    const url = new URL(req.url);
    // 2단계 확인: 기수 라벨 재입력(09-RECRUIT-DESIGN §8).
    const confirmLabel = url.searchParams.get('confirmLabel');

    const blocked = cohortDeleteBlock({
      cohort,
      applicantCount: applicantIds.length,
      confirmLabel,
    });
    if (blocked) {
      return NextResponse.json({ error: blocked.error, message: blocked.message }, { status: blocked.status });
    }
    if (!cohort) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const outcome = await deleteCohort(id);
    if (outcome.status === 'not_found') {
      return NextResponse.json({ error: 'not_found', message: '삭제하려는 기수를 찾을 수 없습니다.' }, { status: 404 });
    }
    if (outcome.status === 'has_applicants') {
      const concurrentBlock = cohortDeleteBlock({
        cohort,
        applicantCount: outcome.applicantCount,
        confirmLabel,
      });
      return NextResponse.json(
        { error: concurrentBlock?.error ?? 'has_applicants', message: concurrentBlock?.message },
        { status: 409 }
      );
    }

    const deleted = outcome.cohort;

    await recordAudit(
      db,
      buildAuditEntry({
        actorUserId: actor.userId,
        action: 'recruit.cohort.delete',
        targetTable: 'recruit_cohorts',
        targetId: id,
        before: { label: cohort.label },
        severity: 'high',
      })
    );

    // 공고 포스터 이미지도 스토리지에서 정리한다(실패해도 DB 삭제는 유지).
    if (cohort.noticeImages?.length) {
      await Promise.all(cohort.noticeImages.map((imgUrl) => deleteNoticeImageByUrl(imgUrl)));
    }

    return NextResponse.json({ ok: true, deleted: { id: deleted.id, label: deleted.label } });
  } catch (e) {
    return internalError('recruit/cohorts DELETE', e);
  }
}
