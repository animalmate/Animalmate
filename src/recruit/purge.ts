// F9 모집 종료 후 지원자 PII 일괄 데이터 폐기 서비스
// 스펙: docs/09-RECRUIT-DESIGN.md §8
// 2단계 확인 후 지원자 인적사항, 점수, 메모 전량 Hard Delete. 익명 집계 통계만 둔다.

import { db } from '../db/client';
import { recruitCohorts, recruitApplicants, recruitScores, screenNotes, recruitSlots, recruitDutyAssignments } from '../db/schema';
import { eq, like } from 'drizzle-orm';
import { recordAudit, buildAuditEntry } from '../auth/audit';
import { purgeBlockReason } from './purge-rules';
import { cohortNoteKeyPrefix } from './note-keys';

/** 폐기를 실행하면 안 되는 상황(없는 기수·이미 폐기됨). 라우트에서 4xx 로 돌려준다. */
export class PurgeNotAllowedError extends Error {}

const avg = (nums: number[]): number | null =>
  nums.length > 0 ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : null;

export async function purgeCohortApplicants(cohortId: string, actorUserId: string) {
  return db.transaction(async (tx) => {
    // 0. 폐기해도 되는 기수인지 먼저 확인한다.
    //    - 없는 기수를 지우면 아무것도 안 지우고 success 를 돌려줘서, 엉뚱한 id 를 넣은 걸 모른 채 넘어간다.
    //    - 이미 폐기한 기수를 또 폐기하면 지원자가 0명이라 archived_stats 가 전부 0 으로 덮여,
    //      삭제 후 유일하게 남는 집계가 사라진다(복구 불가). 확인 문구만 통과하면 벌어진다.
    const [cohort] = await tx
      .select({ id: recruitCohorts.id, label: recruitCohorts.label, archivedStats: recruitCohorts.archivedStats })
      .from(recruitCohorts)
      .where(eq(recruitCohorts.id, cohortId))
      .for('update');

    const blocked = purgeBlockReason(cohort);
    if (blocked) throw new PurgeNotAllowedError(blocked);

    // 1. 해당 기수의 지원자 및 점수 통계 산출 (익명 집계)
    const applicants = await tx
      .select({ id: recruitApplicants.id, status: recruitApplicants.status })
      .from(recruitApplicants)
      .where(eq(recruitApplicants.cohortId, cohortId));

    const totalCount = applicants.length;
    const docPassCount = applicants.filter((a) =>
      ['doc_pass', 'interview_done', 'interview_noshow', 'final_pass', 'final_fail'].includes(
        a.status
      )
    ).length;
    const finalPassCount = applicants.filter((a) => a.status === 'final_pass').length;

    const scores = await tx
      .select({ score: recruitScores.score, stage: recruitScores.stage })
      .from(recruitScores)
      .innerJoin(recruitApplicants, eq(recruitScores.applicantId, recruitApplicants.id))
      .where(eq(recruitApplicants.cohortId, cohortId));

    const docAvg = avg(scores.filter((s) => s.stage === 'document').map((s) => parseFloat(s.score)));
    const intAvg = avg(scores.filter((s) => s.stage === 'interview').map((s) => parseFloat(s.score)));

    const archivedStats = {
      totalApplicants: totalCount,
      docPassCount,
      finalPassCount,
      docScoreAvg: docAvg,
      interviewScoreAvg: intAvg,
      purgedAt: new Date().toISOString(),
    };

    // 2. 기수 테이블 isClosed, closedAt 및 archivedStats 갱신(파기한 기수는 공개 접수·공고도 자동 마감)
    await tx
      .update(recruitCohorts)
      .set({
        isClosed: true,
        closedAt: new Date(),
        archivedStats,
      })
      .where(eq(recruitCohorts.id, cohortId));

    // 3. 지원자 테이블 Hard Delete (cascade로 slots, scores, memos 자동 삭제)
    await tx.delete(recruitApplicants).where(eq(recruitApplicants.cohortId, cohortId));

    // 4. 이 기수의 공용 메모지도 지운다.
    //    운영진은 메모지에 지원자 실명을 적는다("홍길동 지각"). 지원서만 지우고 메모지를 남기면
    //    "모집 절차가 끝나는 즉시 모두 폐기합니다"라는 공개 고지를 지키지 못한다.
    //    메모지 화면 자체는 재사용 자산이지만 그 내용은 기수 것이다(09-RECRUIT-DESIGN §8).
    await tx.delete(screenNotes).where(like(screenNotes.contextKey, cohortNoteKeyPrefix(cohortId)));

    // 5. 면접 시간표와 대기실 배정도 지운다(면접관 배정은 슬롯에 cascade 로 딸려 간다).
    //    지원자가 사라진 기수에서 시간표는 쓸 데가 없는데, 그 안에는 계정 없는 면접관·도우미의
    //    **실명**(0028)과 줄마다 적는 자유 메모("○○ 지원자 요청으로 15분 지연")가 남는다.
    //    예전에는 지원자 행만 지워서 이것들이 기수 행과 함께 무기한 남았다(2026-10-17 보안 감사).
    //    기수 행 자체는 익명 집계(archived_stats)를 들고 남는다.
    await tx.delete(recruitSlots).where(eq(recruitSlots.cohortId, cohortId));
    await tx.delete(recruitDutyAssignments).where(eq(recruitDutyAssignments.cohortId, cohortId));

    // 6. Audit log 기록 [high]
    await recordAudit(
      tx,
      buildAuditEntry({
        actorUserId,
        action: 'recruit.purge',
        targetTable: 'recruit_cohorts',
        targetId: cohortId,
        after: archivedStats,
        severity: 'high',
      })
    );

    return archivedStats;
  });
}
